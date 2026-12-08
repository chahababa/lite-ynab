import { beforeEach, describe, expect, it, vi } from "vitest";

import { handleMcpMessage } from "./agentMcp";

/** 假的 Supabase：記下每次查詢的 table／動作／篩選條件，並依 table 與動作回傳測試指定的資料。 */
function fakeSupabase(respond: (call: Call) => { data?: unknown; error?: unknown }) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, op: "select", filters: {}, payload: undefined };
    const chain: Record<string, unknown> = {};
    const pass = () => chain;
    for (const method of ["order", "limit", "range", "gte", "lte", "lt"]) chain[method] = pass;
    chain.select = pass;
    chain.eq = (column: string, value: unknown) => ((call.filters[column] = value), chain);
    for (const op of ["insert", "update", "upsert"] as const) {
      chain[op] = (payload: unknown) => ((call.op = op), (call.payload = payload), chain);
    }
    chain.single = pass;
    chain.maybeSingle = () => ((call.single = true), chain);
    chain.then = (resolve: (value: unknown) => unknown) => {
      calls.push(call);
      return Promise.resolve({ data: null, error: null, ...respond(call) }).then(resolve);
    };
    return chain;
  };
  return { client: { from } as never, calls };
}
type Call = { table: string; op: string; filters: Record<string, unknown>; payload: unknown; single?: boolean };

const CATEGORIES = [
  { id: "cat-rent", name: "房租", category_groups: { name: "固定的帳單花費" } },
  { id: "cat-food", name: "飲食", category_groups: { name: "個人" } },
  { id: "cat-food-home", name: "飲食", category_groups: { name: "家庭" } },
];
const PAYMENTS = [{ id: "pay-esun", name: "玉山銀行" }];
const ROW = {
  id: "tx-1",
  date: "2026-12-10",
  amount: 25000,
  note: "12 月房租",
  source: "hermes",
  source_id: "mcp:rent-2026-12",
  categories: { name: "房租", category_groups: { name: "固定的帳單花費" } },
  payment_methods: { name: "玉山銀行" },
};

const options = (call: Call) =>
  call.table === "categories" ? { data: CATEGORIES } : call.table === "payment_methods" ? { data: PAYMENTS } : null;

async function call(supabase: never, name: string, args: Record<string, unknown>) {
  const response = await handleMcpMessage(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    { supabase, userId: "user-1", today: "2026-12-07" },
  );
  const result = (response as { result: { content: { text: string }[]; isError: boolean } }).result;
  return { isError: result.isError, text: result.content[0].text, json: () => JSON.parse(result.content[0].text) };
}

describe("MCP protocol", () => {
  const context = { supabase: fakeSupabase(() => ({})).client, userId: "user-1" };

  it("answers initialize with the client's protocol version and tool capability", async () => {
    const response = await handleMcpMessage(
      { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-03-26" } },
      context,
    );
    expect(response).toMatchObject({
      id: 0,
      result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "lite-ynab" } },
    });
  });

  it("falls back to its newest version for an unknown protocol version", async () => {
    const response = await handleMcpMessage(
      { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "1999-01-01" } },
      context,
    );
    expect(response).toMatchObject({ result: { protocolVersion: "2025-06-18" } });
  });

  it("returns nothing for notifications", async () => {
    expect(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, context)).toBeNull();
  });

  it("lists the tools and offers no delete tool", async () => {
    const response = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, context);
    const names = (response as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name);
    expect(names).toEqual([
      "list_options",
      "list_transactions",
      "get_month_summary",
      "add_transaction",
      "update_transaction",
      "set_budget",
      "list_fixed_expenses",
      "save_fixed_expense",
    ]);
  });

  it("rejects unknown methods, unknown tools and malformed messages", async () => {
    expect(await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "resources/list" }, context)).toMatchObject({ error: { code: -32601 } });
    expect(
      await handleMcpMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "delete_transaction" } }, context),
    ).toMatchObject({ error: { code: -32602 } });
    expect(await handleMcpMessage({ hello: "world" }, context)).toMatchObject({ error: { code: -32600 } });
  });
});

describe("MCP tools", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("add_transaction records an expense for the configured user with a dedupe id", async () => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? (c.op === "insert" ? { data: ROW } : { data: null }));

    const result = await call(client, "add_transaction", {
      amount: 25000,
      category: "固定的帳單花費/房租",
      paymentMethod: "玉山銀行",
      date: "2026-12-10",
      note: "12 月房租",
      dedupeKey: "rent-2026-12",
    });

    expect(result.isError).toBe(false);
    expect(result.json()).toMatchObject({ created: true, transaction: { id: "tx-1", amount: 25000, editableByAgent: true } });
    const insert = calls.find((c) => c.op === "insert");
    expect(insert?.table).toBe("transactions");
    expect(insert?.payload).toMatchObject({
      user_id: "user-1",
      date: "2026-12-10",
      amount: 25000,
      category_id: "cat-rent",
      payment_method_id: "pay-esun",
      source: "hermes",
      source_id: "mcp:rent-2026-12",
    });
  });

  it("add_transaction does not record again when the dedupe key already exists", async () => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? (c.table === "transactions" && c.op === "select" ? { data: ROW } : {}));

    const result = await call(client, "add_transaction", {
      amount: 25000,
      category: "房租",
      paymentMethod: "玉山銀行",
      dedupeKey: "rent-2026-12",
    });

    expect(result.json()).toMatchObject({ created: false, duplicate: true, transaction: { id: "tx-1" } });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("add_transaction returns the existing row when the database reports a duplicate", async () => {
    let lookups = 0;
    const { client } = fakeSupabase((c) => {
      const option = options(c);
      if (option) return option;
      if (c.op === "insert") return { error: { code: "23505" } };
      return { data: lookups++ === 0 ? null : ROW };
    });

    const result = await call(client, "add_transaction", { amount: 25000, category: "房租", paymentMethod: "玉山銀行", dedupeKey: "rent-2026-12" });

    expect(result.json()).toMatchObject({ created: false, duplicate: true });
  });

  it("defaults the date to today in Taipei", async () => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? (c.op === "insert" ? { data: ROW } : {}));

    await call(client, "add_transaction", { amount: 100, category: "個人/飲食", paymentMethod: "玉山銀行" });

    expect(calls.find((c) => c.op === "insert")?.payload).toMatchObject({ date: "2026-12-07", source_id: null });
  });

  it.each([
    ["zero amount", { amount: 0, category: "房租", paymentMethod: "玉山銀行" }, /amount/],
    ["decimal amount", { amount: 10.5, category: "房租", paymentMethod: "玉山銀行" }, /amount/],
    ["text amount", { amount: "100", category: "房租", paymentMethod: "玉山銀行" }, /amount/],
    ["impossible date", { amount: 100, category: "房租", paymentMethod: "玉山銀行", date: "2026-02-30" }, /date/],
    ["unknown category", { amount: 100, category: "不存在", paymentMethod: "玉山銀行" }, /找不到分類/],
    ["ambiguous category", { amount: 100, category: "飲食", paymentMethod: "玉山銀行" }, /大項\/小項/],
    ["unknown payment method", { amount: 100, category: "房租", paymentMethod: "比特幣" }, /找不到付款方式/],
  ])("add_transaction rejects %s without writing", async (_label, args, message) => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? {});

    const result = await call(client, "add_transaction", args);

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(message);
    expect(calls.some((c) => c.op !== "select")).toBe(false);
  });

  it("update_transaction only touches the agent's own rows of the configured user", async () => {
    const { client, calls } = fakeSupabase((c) => (c.op === "update" ? { data: [{ ...ROW, amount: 26000 }] } : {}));

    const result = await call(client, "update_transaction", { dedupeKey: "rent-2026-12", amount: 26000 });

    expect(result.json()).toMatchObject({ updated: true, transaction: { amount: 26000 } });
    const update = calls.find((c) => c.op === "update");
    expect(update?.payload).toEqual({ amount: 26000 });
    expect(update?.filters).toEqual({ user_id: "user-1", source: "hermes", source_id: "mcp:rent-2026-12" });
  });

  it("update_transaction reports when nothing matched (for example a manually entered row)", async () => {
    const { client } = fakeSupabase((c) => (c.op === "update" ? { data: [] } : {}));

    const result = await call(client, "update_transaction", { transactionId: "tx-manual", amount: 1 });

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/不是 agent 記的/);
  });

  it("update_transaction needs a target and at least one change", async () => {
    const { client, calls } = fakeSupabase(() => ({}));

    expect((await call(client, "update_transaction", { amount: 5 })).isError).toBe(true);
    expect((await call(client, "update_transaction", { transactionId: "tx-1" })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("set_budget overwrites one category's budget for the month and reports the old value", async () => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? (c.table === "budgets" && c.op === "select" ? { data: { allocated: 5000 } } : {}));

    const result = await call(client, "set_budget", { category: "個人/飲食", amount: 12000 });

    expect(result.json()).toEqual({ month: "2026-12", category: "個人/飲食", previousBudget: 5000, budget: 12000 });
    expect(calls.find((c) => c.op === "upsert")?.payload).toEqual({
      user_id: "user-1",
      month_id: "2026-12",
      category_id: "cat-food",
      allocated: 12000,
    });
  });

  it("set_budget rejects a negative amount and a malformed month", async () => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? {});

    expect((await call(client, "set_budget", { category: "房租", amount: -1 })).isError).toBe(true);
    expect((await call(client, "set_budget", { category: "房租", amount: 1, month: "2026-13" })).isError).toBe(true);
    expect(calls.some((c) => c.op !== "select")).toBe(false);
  });

  it("get_month_summary combines budget, spending and income per category", async () => {
    const { client } = fakeSupabase((c) => {
      const option = options(c);
      if (option) return option;
      if (c.table === "budgets") return { data: [{ category_id: "cat-food", allocated: 12000 }] };
      if (c.table === "monthly_incomes") return { data: { amount: 90000 } };
      return { data: [{ category_id: "cat-food", amount: 300 }, { category_id: "cat-food", amount: 200 }, { category_id: "cat-rent", amount: 25000 }] };
    });

    const result = await call(client, "get_month_summary", {});

    expect(result.json()).toEqual({
      month: "2026-12",
      income: 90000,
      totalBudget: 12000,
      totalSpent: 25500,
      categories: [
        { category: "固定的帳單花費/房租", budget: 0, spent: 25000, remaining: -25000 },
        { category: "個人/飲食", budget: 12000, spent: 500, remaining: 11500 },
      ],
    });
  });

  it("list_transactions defaults to this month and scopes to the configured user", async () => {
    const { client, calls } = fakeSupabase((c) => (c.table === "transactions" ? { data: [ROW] } : {}));

    const result = await call(client, "list_transactions", {});

    expect(result.json()).toMatchObject({ from: "2026-12-01", to: "2026-12-07", count: 1, transactions: [{ dedupeKey: "rent-2026-12" }] });
    expect(calls[0].filters).toEqual({ user_id: "user-1" });
  });

  it("hides database error details from the agent", async () => {
    const { client } = fakeSupabase(() => ({ error: { message: "relation secret_table does not exist" } }));

    const result = await call(client, "list_options", {});

    expect(result.isError).toBe(true);
    expect(result.text).not.toMatch(/secret_table/);
  });
});

describe("MCP fixed expense tools", () => {
  const RULE = {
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

  it("list_fixed_expenses shows each rule with this month's status", async () => {
    const { client, calls } = fakeSupabase(
      (c) => options(c) ?? (c.table === "recurring_expenses" ? { data: [RULE] } : { data: [] }),
    );

    const result = await call(client, "list_fixed_expenses", {});

    expect(result.json()).toEqual({
      month: "2026-12",
      fixedExpenses: [
        {
          name: "房租",
          amount: 35000,
          dayOfMonth: 10,
          category: "固定的帳單花費/房租",
          paymentMethod: "玉山銀行",
          amountMode: "fixed",
          enabled: true,
          startMonth: "2026-12",
          thisMonth: { status: "upcoming", dueDate: "2026-12-10", text: "這個月還沒到期" },
        },
      ],
    });
    expect(calls.every((c) => c.filters.user_id === "user-1")).toBe(true);
  });

  it("save_fixed_expense changes only the given fields of an existing rule", async () => {
    const { client, calls } = fakeSupabase(
      (c) =>
        options(c) ??
        (c.table === "recurring_expenses" ? { data: c.op === "update" ? { ...RULE, amount: 36000 } : RULE } : {}),
    );

    const result = await call(client, "save_fixed_expense", { name: "房租", amount: 36000 });

    expect(result.json()).toMatchObject({ created: false, before: { amount: 35000 }, fixedExpense: { amount: 36000 } });
    const update = calls.find((c) => c.op === "update");
    expect(update?.filters).toEqual({ user_id: "user-1", id: "rule-rent" });
    expect(update?.payload).toMatchObject({ amount: 36000 });
    expect(Object.keys(update?.payload as object).sort()).toEqual(["amount", "updated_at"]);
  });

  it("save_fixed_expense can pause a rule", async () => {
    const { client, calls } = fakeSupabase(
      (c) => options(c) ?? (c.table === "recurring_expenses" ? { data: c.op === "update" ? { ...RULE, enabled: false } : RULE } : {}),
    );
    const result = await call(client, "save_fixed_expense", { name: "房租", enabled: false });
    expect(result.json()).toMatchObject({ fixedExpense: { enabled: false } });
    expect(calls.find((c) => c.op === "update")?.payload).toMatchObject({ enabled: false });
  });

  it("save_fixed_expense creates a new rule starting this month", async () => {
    const created = { ...RULE, id: "rule-new", name: "定期存款", amount: 100000, day_of_month: 5 };
    const { client, calls } = fakeSupabase(
      (c) => options(c) ?? (c.table === "recurring_expenses" ? { data: c.op === "insert" ? created : null } : {}),
    );

    const result = await call(client, "save_fixed_expense", {
      name: "定期存款",
      amount: 100000,
      dayOfMonth: 5,
      category: "固定的帳單花費/房租",
      paymentMethod: "玉山銀行",
    });

    expect(result.json()).toMatchObject({ created: true, fixedExpense: { name: "定期存款", amount: 100000 } });
    expect(calls.find((c) => c.op === "insert")?.payload).toEqual({
      user_id: "user-1",
      name: "定期存款",
      amount: 100000,
      day_of_month: 5,
      category_id: "cat-rent",
      payment_method_id: "pay-esun",
      start_month: "2026-12",
    });
  });

  it("save_fixed_expense refuses an incomplete new rule and bad values without writing", async () => {
    const { client, calls } = fakeSupabase((c) => options(c) ?? { data: null });

    expect((await call(client, "save_fixed_expense", { name: "新的", amount: 100 })).text).toContain("必須填 amount、dayOfMonth、category、paymentMethod");
    expect((await call(client, "save_fixed_expense", { name: "房租", dayOfMonth: 32 })).text).toContain("1 到 31");
    expect((await call(client, "save_fixed_expense", { name: "房租", amount: 0 })).isError).toBe(true);
    expect((await call(client, "save_fixed_expense", { name: "房租", amountMode: "sometimes" })).isError).toBe(true);
    expect(calls.some((c) => c.op !== "select")).toBe(false);
  });
});
