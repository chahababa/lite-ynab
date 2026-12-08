import { describe, expect, it, vi } from "vitest";

import {
  buildRecurringTransaction,
  formatRecurringRunMessage,
  getRecurringStatus,
  recurringDueDate,
  shouldRemindToday,
  type RecurringExpense,
  type RecurringMonthTransaction,
} from "./recurringExpenses";
import { runRecurringExpenses } from "./recurringExpensesServer";

const RENT: RecurringExpense = {
  id: "rule-rent",
  name: "房租",
  amount: 35000,
  day_of_month: 10,
  category_id: "cat-rent",
  payment_method_id: "pay-esun",
  amount_mode: "fixed",
  enabled: true,
  start_month: "2026-12",
};
const GAS: RecurringExpense = { ...RENT, id: "rule-gas", name: "瓦斯費", amount: 800, day_of_month: 5, category_id: "cat-gas", amount_mode: "variable" };

const tx = (overrides: Partial<RecurringMonthTransaction>): RecurringMonthTransaction => ({
  category_id: "cat-rent",
  amount: 35000,
  source: "manual",
  source_id: null,
  ...overrides,
});

describe("recurringDueDate", () => {
  it("uses the last day of the month when the day does not exist", () => {
    expect(recurringDueDate(31, "2027-02")).toBe("2027-02-28");
    expect(recurringDueDate(31, "2028-02")).toBe("2028-02-29");
    expect(recurringDueDate(5, "2026-12")).toBe("2026-12-05");
  });
});

describe("getRecurringStatus", () => {
  it("waits until the due day, then is due", () => {
    expect(getRecurringStatus(RENT, [], "2026-12-09").status).toBe("upcoming");
    expect(getRecurringStatus(RENT, [], "2026-12-10")).toEqual({ status: "due", dueDate: "2026-12-10", daysOverdue: 0 });
    expect(getRecurringStatus(RENT, [], "2026-12-25").status).toBe("due");
  });

  it("is posted once this rule's transaction for the month exists, even if the rule is paused later", () => {
    const posted = [tx({ source: "recurring", source_id: "rule-rent:2026-12" })];
    expect(getRecurringStatus(RENT, posted, "2026-12-20").status).toBe("posted");
    expect(getRecurringStatus({ ...RENT, enabled: false }, posted, "2026-12-20").status).toBe("posted");
    // 上個月記的不算這個月
    expect(getRecurringStatus(RENT, [tx({ source: "recurring", source_id: "rule-rent:2026-11", amount: 1 })], "2026-12-20").status).toBe("due");
  });

  it("does not record again when the same category and amount was already entered another way", () => {
    expect(getRecurringStatus(RENT, [tx({})], "2026-12-10").status).toBe("recorded_elsewhere");
    expect(getRecurringStatus(RENT, [tx({ amount: 34000 })], "2026-12-10").status).toBe("due");
    expect(getRecurringStatus(RENT, [tx({ category_id: "cat-other" })], "2026-12-10").status).toBe("due");
  });

  it("respects pause and start month", () => {
    expect(getRecurringStatus({ ...RENT, enabled: false }, [], "2026-12-10").status).toBe("paused");
    expect(getRecurringStatus({ ...RENT, start_month: "2027-01" }, [], "2026-12-10").status).toBe("not_started");
  });

  it("never auto-posts a variable amount; it waits for the amount unless the category already has an entry", () => {
    expect(getRecurringStatus(GAS, [], "2026-12-05").status).toBe("needs_amount");
    expect(getRecurringStatus(GAS, [tx({ category_id: "cat-gas", amount: 912 })], "2026-12-05").status).toBe("recorded_elsewhere");
  });
});

describe("shouldRemindToday", () => {
  it("reminds on the due day and every third day after", () => {
    expect([-1, 0, 1, 2, 3, 4, 6].map(shouldRemindToday)).toEqual([false, true, false, false, true, false, true]);
  });
});

describe("formatRecurringRunMessage", () => {
  it("says nothing when nothing happened", () => {
    expect(formatRecurringRunMessage({ posted: [], reminders: [], failed: [] })).toBeNull();
  });

  it("lists what was posted, what needs an amount and what failed", () => {
    const message = formatRecurringRunMessage({
      posted: [{ name: "房租", amount: 35000, date: "2026-12-10" }],
      reminders: [{ name: "瓦斯費", amount: 800, date: "2026-12-05" }],
      failed: ["車貸"],
    });
    expect(message).toContain("・房租 $35,000（2026-12-10）");
    expect(message).toContain("・瓦斯費（上次設定 $800，2026-12-05 到期）");
    expect(message).toContain("沒有記成功，明天會再試：車貸");
  });
});

/** 假的 Supabase：依 table 與動作回傳指定資料，並記下寫入內容與篩選條件。 */
function fakeSupabase(rules: RecurringExpense[], monthRows: RecurringMonthTransaction[], insertError: { code: string } | null = null) {
  const inserts: Record<string, unknown>[] = [];
  const filters: { table: string; column: string; value: unknown }[] = [];
  const from = (table: string) => {
    let op = "select";
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "order", "range", "gte", "lt"]) chain[method] = () => chain;
    chain.eq = (column: string, value: unknown) => (filters.push({ table, column, value }), chain);
    chain.insert = (payload: Record<string, unknown>) => ((op = "insert"), inserts.push(payload), chain);
    chain.then = (resolve: (value: unknown) => unknown) =>
      Promise.resolve(
        op === "insert" ? { data: null, error: insertError } : { data: table === "recurring_expenses" ? rules : monthRows, error: null },
      ).then(resolve);
    return chain;
  };
  return { client: { from } as never, inserts, filters };
}

describe("runRecurringExpenses", () => {
  it("posts due fixed expenses for the configured user and reminds about variable ones", async () => {
    const { client, inserts, filters } = fakeSupabase([GAS, RENT], []);

    const result = await runRecurringExpenses({ supabase: client, userId: " user-1 ", today: "2026-12-11" });

    expect(result).toEqual({
      posted: [{ name: "房租", amount: 35000, date: "2026-12-10" }],
      reminders: [{ name: "瓦斯費", amount: 800, date: "2026-12-05" }], // 到期第 6 天，剛好是提醒日
      failed: [],
    });
    expect(inserts).toEqual([
      {
        user_id: "user-1",
        date: "2026-12-10",
        amount: 35000,
        category_id: "cat-rent",
        payment_method_id: "pay-esun",
        note: "房租",
        source: "recurring",
        source_id: "rule-rent:2026-12",
        source_text: "[recurring] 2026-12-10 房租 35000",
        metadata: { recurring: { ruleId: "rule-rent", month: "2026-12", amountMode: "fixed" } },
      },
    ]);
    expect(filters.filter((f) => f.column === "user_id").map((f) => f.value)).toEqual(["user-1", "user-1"]);
    expect(filters).toContainEqual({ table: "recurring_expenses", column: "enabled", value: true });
  });

  it("does nothing when everything is already posted or not yet due", async () => {
    const { client, inserts } = fakeSupabase([RENT], [tx({ source: "recurring", source_id: "rule-rent:2026-12" })]);
    expect(await runRecurringExpenses({ supabase: client, userId: "user-1", today: "2026-12-12" })).toEqual({ posted: [], reminders: [], failed: [] });
    expect(inserts).toHaveLength(0);

    const early = fakeSupabase([RENT], []);
    await runRecurringExpenses({ supabase: early.client, userId: "user-1", today: "2026-12-09" });
    expect(early.inserts).toHaveLength(0);
  });

  it("treats a duplicate from the database as already done and reports other failures", async () => {
    const duplicate = fakeSupabase([RENT], [], { code: "23505" });
    expect(await runRecurringExpenses({ supabase: duplicate.client, userId: "user-1", today: "2026-12-10" })).toEqual({
      posted: [],
      reminders: [],
      failed: [],
    });

    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = fakeSupabase([RENT], [], { code: "23503" });
    expect((await runRecurringExpenses({ supabase: broken.client, userId: "user-1", today: "2026-12-10" })).failed).toEqual(["房租"]);
  });

  it("refuses to run without a tenant", async () => {
    await expect(runRecurringExpenses({ supabase: fakeSupabase([], []).client, userId: " ", today: "2026-12-10" })).rejects.toThrow("tenant");
  });
});

describe("buildRecurringTransaction", () => {
  it("lets the user confirm a different amount for a variable expense", () => {
    expect(buildRecurringTransaction(GAS, "2026-12", 912)).toMatchObject({ date: "2026-12-05", amount: 912, source_id: "rule-gas:2026-12" });
  });
});
