import { describe, expect, it } from "vitest";

import { addDays, buildDashboardSummary, isDateString, monthBounds, summaryDateRange, weekRange } from "./dashboardSummary";
import type { Budget, Category, CategoryGroup, Transaction } from "./types";

const USER = "user-1";

const groups: CategoryGroup[] = [
  { id: "g-personal", user_id: USER, name: "個人", sort_order: 1 },
  { id: "g-family", user_id: USER, name: "家庭", sort_order: 2 },
];

function category(id: string, name: string, groupId: string, sortOrder: number): Category {
  return {
    id,
    user_id: USER,
    category_group_id: groupId,
    name,
    is_auto: false,
    auto_amount: 0,
    is_quick: false,
    sort_order: sortOrder,
  };
}

const categories: Category[] = [
  category("c-transport", "交通", "g-personal", 2),
  category("c-food", "外食", "g-personal", 1),
  category("c-daily", "日用品", "g-family", 1),
  category("c-unused", "沒用到", "g-family", 2),
];

function budget(categoryId: string, allocated: number, monthId = "2026-11"): Budget {
  return { id: `b-${categoryId}-${monthId}`, user_id: USER, month_id: monthId, category_id: categoryId, allocated };
}

let counter = 0;
function tx(date: string, amount: number, categoryId: string): Transaction {
  counter += 1;
  return {
    id: `t-${counter}`,
    user_id: USER,
    date,
    amount,
    category_id: categoryId,
    payment_method_id: "p-1",
    note: "",
    source: "manual",
    source_text: null,
    source_id: null,
    metadata: {},
  };
}

describe("date helpers", () => {
  it("validates real dates only", () => {
    expect(isDateString("2026-11-30")).toBe(true);
    expect(isDateString("2028-02-29")).toBe(true);
    expect(isDateString("2026-02-30")).toBe(false);
    expect(isDateString("2026-13-01")).toBe(false);
    expect(isDateString("2026/11/30")).toBe(false);
    expect(isDateString(undefined)).toBe(false);
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("uses Monday to Sunday weeks", () => {
    expect(weekRange("2026-11-30")).toEqual({ start: "2026-11-30", end: "2026-12-06" }); // 週一
    expect(weekRange("2026-12-06")).toEqual({ start: "2026-11-30", end: "2026-12-06" }); // 週日
    expect(weekRange("2026-11-29")).toEqual({ start: "2026-11-23", end: "2026-11-29" }); // 週日
    expect(weekRange("2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03" }); // 跨年
  });

  it("computes month bounds including leap years", () => {
    expect(monthBounds("2026-11-30")).toEqual({ id: "2026-11", start: "2026-11-01", endExclusive: "2026-12-01", days: 30 });
    expect(monthBounds("2026-12-15")).toEqual({ id: "2026-12", start: "2026-12-01", endExclusive: "2027-01-01", days: 31 });
    expect(monthBounds("2028-02-10").days).toBe(29);
    expect(monthBounds("2027-02-10").days).toBe(28);
  });

  it("covers this month, this week and last week in the query range", () => {
    // 月底：本週跨到下個月
    expect(summaryDateRange("2026-11-30")).toEqual({ start: "2026-11-01", endExclusive: "2026-12-07" });
    // 月初：上週落在上個月
    expect(summaryDateRange("2026-12-01")).toEqual({ start: "2026-11-23", endExclusive: "2027-01-01" });
    // 月中：整個月就夠了
    expect(summaryDateRange("2026-11-18")).toEqual({ start: "2026-11-01", endExclusive: "2026-12-01" });
  });
});

describe("buildDashboardSummary", () => {
  const TODAY = "2026-11-18"; // 週三；本週 11/16–11/22，上週 11/9–11/15

  const base = {
    today: TODAY,
    groups,
    categories,
    budgets: [budget("c-food", 6000), budget("c-transport", 3000), budget("c-daily", 4000), budget("c-unused", 1000)],
    transactions: [
      tx("2026-11-02", 1200, "c-food"),
      tx("2026-11-10", 800, "c-food"), // 上週
      tx("2026-11-12", 500, "c-transport"), // 上週
      tx("2026-11-16", 300, "c-food"), // 本週
      tx("2026-11-18", 450, "c-transport"), // 本週
      tx("2026-10-31", 9999, "c-food"), // 上個月，不算
    ],
  };

  it("sums this week, last week and the month", () => {
    const summary = buildDashboardSummary(base);
    expect(summary.asOf).toBe(TODAY);
    expect(summary.week).toEqual({ start: "2026-11-16", end: "2026-11-22", spent: 750 });
    expect(summary.lastWeek).toEqual({ start: "2026-11-09", end: "2026-11-15", spent: 1300 });
    expect(summary.month).toEqual({ id: "2026-11", budget: 14000, spent: 3250, remaining: 10750, elapsedRatio: 0.6 });
  });

  it("lists categories by group order then category order, with per-category numbers", () => {
    const summary = buildDashboardSummary(base);
    expect(summary.categories).toEqual([
      { name: "外食", group: "個人", budget: 6000, spent: 2300, remaining: 3700, weekSpent: 300 },
      { name: "交通", group: "個人", budget: 3000, spent: 950, remaining: 2050, weekSpent: 450 },
      { name: "日用品", group: "家庭", budget: 4000, spent: 0, remaining: 4000, weekSpent: 0 },
      { name: "沒用到", group: "家庭", budget: 1000, spent: 0, remaining: 1000, weekSpent: 0 },
    ]);
  });

  it("reports overspending as a negative remaining", () => {
    const summary = buildDashboardSummary({
      ...base,
      budgets: [budget("c-food", 2000)],
      transactions: [tx("2026-11-05", 2600, "c-food")],
    });
    expect(summary.categories[0]).toMatchObject({ budget: 2000, spent: 2600, remaining: -600 });
    expect(summary.month.remaining).toBe(-600);
  });

  it("includes categories that have spending but no budget", () => {
    const summary = buildDashboardSummary({
      ...base,
      budgets: [],
      transactions: [tx("2026-11-17", 700, "c-daily")],
    });
    expect(summary.categories).toEqual([
      { name: "日用品", group: "家庭", budget: 0, spent: 700, remaining: -700, weekSpent: 700 },
    ]);
    expect(summary.month).toMatchObject({ budget: 0, spent: 700, remaining: -700 });
  });

  it("ignores budgets that belong to another month", () => {
    const summary = buildDashboardSummary({
      ...base,
      budgets: [budget("c-food", 6000), budget("c-food", 99999, "2026-10")],
      transactions: [],
    });
    expect(summary.month.budget).toBe(6000);
  });

  it("counts last week even when it falls in the previous month, without adding it to this month", () => {
    const summary = buildDashboardSummary({
      today: "2026-12-01", // 週二；本週 11/30–12/6，上週 11/23–11/29
      groups,
      categories,
      budgets: [budget("c-food", 6000, "2026-12")],
      transactions: [
        tx("2026-11-25", 400, "c-food"), // 上週、上個月
        tx("2026-11-30", 250, "c-food"), // 本週、上個月
        tx("2026-12-01", 100, "c-food"), // 本週、本月
      ],
    });
    expect(summary.lastWeek.spent).toBe(400);
    expect(summary.week.spent).toBe(350);
    expect(summary.month).toMatchObject({ id: "2026-12", spent: 100, remaining: 5900 });
    expect(summary.categories[0]).toMatchObject({ spent: 100, weekSpent: 350 });
  });

  it("returns zeros when there is nothing at all", () => {
    const summary = buildDashboardSummary({ today: TODAY, groups: [], categories: [], budgets: [], transactions: [] });
    expect(summary.week.spent).toBe(0);
    expect(summary.lastWeek.spent).toBe(0);
    expect(summary.month).toMatchObject({ budget: 0, spent: 0, remaining: 0 });
    expect(summary.categories).toEqual([]);
  });

  it("computes the elapsed ratio from the day of month", () => {
    const at = (today: string) => buildDashboardSummary({ ...base, today, transactions: [], budgets: [] }).month.elapsedRatio;
    expect(at("2026-11-01")).toBe(0.033);
    expect(at("2026-11-30")).toBe(1);
    expect(at("2028-02-29")).toBe(1);
  });

  it("labels a category whose group is missing instead of dropping it", () => {
    const summary = buildDashboardSummary({
      ...base,
      groups: [],
      budgets: [budget("c-food", 1000)],
      transactions: [],
    });
    expect(summary.categories).toEqual([
      { name: "外食", group: "未分組", budget: 1000, spent: 0, remaining: 1000, weekSpent: 0 },
    ]);
  });

  it("treats a corrupt amount as zero instead of producing NaN", () => {
    const broken = { ...tx("2026-11-17", 0, "c-food"), amount: Number.NaN };
    const summary = buildDashboardSummary({ ...base, transactions: [broken, tx("2026-11-17", 100, "c-food")] });
    expect(summary.week.spent).toBe(100);
  });

  it("rejects an invalid date", () => {
    expect(() => buildDashboardSummary({ ...base, today: "2026-02-30" })).toThrow("Invalid date");
  });
});
