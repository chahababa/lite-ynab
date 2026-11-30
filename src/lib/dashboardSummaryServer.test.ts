import { describe, expect, it, vi } from "vitest";

import { fetchDashboardSummary } from "./dashboardSummaryServer";

type Call = { table: string; method: string; args: unknown[] };

function createSupabase(tables: Record<string, unknown[]>, errorTable?: string) {
  const calls: Call[] = [];
  const from = vi.fn((table: string) => {
    const result = { data: tables[table] ?? [], error: table === errorTable ? new Error(`boom: ${table}`) : null };
    const record = (method: string) =>
      vi.fn((...args: unknown[]) => {
        calls.push({ table, method, args });
        return query;
      });
    const query = {
      select: record("select"),
      eq: record("eq"),
      order: record("order"),
      gte: record("gte"),
      lt: record("lt"),
      // 寫入類的方法如果被呼叫，測試會抓到。
      insert: record("insert"),
      update: record("update"),
      upsert: record("upsert"),
      delete: record("delete"),
      then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
    };
    return query;
  });
  return { supabase: { from }, calls, from };
}

describe("fetchDashboardSummary", () => {
  it("requires an explicit tenant before touching the database", async () => {
    const { supabase, from } = createSupabase({});
    await expect(fetchDashboardSummary({ supabase: supabase as never, userId: "  ", today: "2026-11-18" })).rejects.toThrow(
      "Dashboard summary requires explicit tenant scope",
    );
    expect(from).not.toHaveBeenCalled();
  });

  it("scopes every read to the tenant and never writes", async () => {
    const { supabase, calls } = createSupabase({});
    await fetchDashboardSummary({ supabase: supabase as never, userId: " user-1 ", today: "2026-11-18" });

    const tables = ["category_groups", "categories", "budgets", "transactions"];
    for (const table of tables) {
      const scoped = calls.some((c) => c.table === table && c.method === "eq" && c.args[0] === "user_id" && c.args[1] === "user-1");
      expect(scoped, `${table} must be filtered by user_id`).toBe(true);
    }
    expect(new Set(calls.map((c) => c.table))).toEqual(new Set(tables));
    expect(calls.filter((c) => ["insert", "update", "upsert", "delete"].includes(c.method))).toEqual([]);
  });

  it("reads this month's budgets and the date range that covers month, this week and last week", async () => {
    const { supabase, calls } = createSupabase({});
    await fetchDashboardSummary({ supabase: supabase as never, userId: "user-1", today: "2026-12-01" });

    expect(calls).toContainEqual({ table: "budgets", method: "eq", args: ["month_id", "2026-12"] });
    expect(calls).toContainEqual({ table: "transactions", method: "gte", args: ["date", "2026-11-23"] });
    expect(calls).toContainEqual({ table: "transactions", method: "lt", args: ["date", "2027-01-01"] });
  });

  it("builds the summary from what the database returns", async () => {
    const { supabase } = createSupabase({
      category_groups: [{ id: "g1", user_id: "user-1", name: "個人", sort_order: 1 }],
      categories: [
        { id: "c1", user_id: "user-1", category_group_id: "g1", name: "外食", is_auto: false, auto_amount: 0, is_quick: true, sort_order: 1 },
      ],
      budgets: [{ id: "b1", user_id: "user-1", month_id: "2026-11", category_id: "c1", allocated: 6000 }],
      transactions: [
        { id: "t1", user_id: "user-1", date: "2026-11-17", amount: 250, category_id: "c1" },
        { id: "t2", user_id: "user-1", date: "2026-11-10", amount: 400, category_id: "c1" },
      ],
    });

    const summary = await fetchDashboardSummary({ supabase: supabase as never, userId: "user-1", today: "2026-11-18" });
    expect(summary.week.spent).toBe(250);
    expect(summary.lastWeek.spent).toBe(400);
    expect(summary.month).toMatchObject({ budget: 6000, spent: 650, remaining: 5350 });
    expect(summary.categories).toEqual([{ name: "外食", group: "個人", budget: 6000, spent: 650, remaining: 5350, weekSpent: 250 }]);
  });

  it("throws when any query fails instead of returning partial numbers", async () => {
    const { supabase } = createSupabase({}, "budgets");
    await expect(fetchDashboardSummary({ supabase: supabase as never, userId: "user-1", today: "2026-11-18" })).rejects.toThrow(
      "boom: budgets",
    );
  });
});
