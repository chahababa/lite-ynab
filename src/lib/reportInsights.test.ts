import { describe, expect, it } from "vitest";

import { buildReportInsights, describeReport, isLargeExpense } from "./reportInsights";
import type { ReportBreakdownItem, ReportData, TransactionWithCategory } from "./types";

const category = (id: string, allocated: number, spent: number): ReportBreakdownItem => ({
  id,
  name: id,
  allocated,
  spent,
  remaining: allocated - spent,
  transactionCount: spent > 0 ? 1 : 0,
  previousSpent: 0,
  deltaSpent: spent,
});

const transaction = (id: string, amount: number, categoryId: string, source: TransactionWithCategory["source"] = "manual") =>
  ({
    id,
    user_id: "user-1",
    date: "2026-11-09",
    amount,
    category_id: categoryId,
    payment_method_id: "pm",
    note: id,
    source,
    source_text: null,
    source_id: null,
    metadata: {},
    categoryGroupName: "家庭",
    categoryName: categoryId,
    paymentMethodName: "信用卡",
  }) satisfies TransactionWithCategory;

const report = (overrides: Partial<ReportData> = {}): ReportData =>
  ({
    summary: { income: 150000, allocated: 60000, spent: 163000 },
    categories: [category("飲食", 30000, 40000), category("設備", 0, 88000), category("房租", 35000, 35000), category("車貸", 0, 0), category("旅遊", 6000, 0)],
    transactions: [
      transaction("冰箱", 84200, "設備"),
      transaction("沙發", 3800, "設備"),
      transaction("房租", 35000, "房租", "recurring"),
      transaction("聚餐", 4000, "飲食"),
    ],
    ...overrides,
  }) as ReportData;

describe("reportInsights", () => {
  it("counts a single big purchase as large but not a fixed expense of the same size", () => {
    expect(isLargeExpense({ amount: 20000, source: "manual" })).toBe(true);
    expect(isLargeExpense({ amount: 19999, source: "manual" })).toBe(false);
    expect(isLargeExpense({ amount: 35000, source: "recurring" })).toBe(false);
  });

  it("separates large expenses from everyday spending", () => {
    const insights = buildReportInsights(report());

    expect(insights.largeExpenses.map((item) => item.id)).toEqual(["冰箱"]);
    expect(insights.largeTotal).toBe(84200);
    expect(insights.everydaySpent).toBe(78800);
    expect(insights.topExpenses.map((item) => item.id)).toEqual(["房租", "聚餐", "沙發"]);
  });

  it("puts overspent items first and hides items with neither spending nor budget", () => {
    const insights = buildReportInsights(report());

    expect(insights.budgetRows.map((row) => row.id)).toEqual(["設備", "飲食", "房租", "旅遊"]);
    expect(insights.overspentRows.map((row) => [row.id, row.overspent])).toEqual([["設備", 88000], ["飲食", 10000]]);
    expect(insights.idleRows.map((row) => row.id)).toEqual(["車貸"]);
  });

  it("writes a plain-language conclusion", () => {
    const lines = describeReport(buildReportInsights(report()), { monthLabel: "2026 年 11 月", inProgress: false });

    expect(lines[0]).toMatch(/^2026 年 11 月花了 \$163,000，超出預算 \$103,000。$/);
    expect(lines[1]).toMatch(/其中 1 筆大筆支出共 \$84,200，扣掉後日常花費是 \$78,800。/);
    expect(lines[2]).toBe("超支的項目：設備、飲食。");
  });

  it("handles a month in progress, a month under budget and an empty month", () => {
    const under = buildReportInsights(report({ summary: { income: 0, allocated: 60000, spent: 4000 } as ReportData["summary"], categories: [category("飲食", 30000, 4000)], transactions: [transaction("聚餐", 4000, "飲食")] }));
    expect(describeReport(under, { monthLabel: "2026 年 12 月", inProgress: true })).toEqual([
      expect.stringMatching(/^2026 年 12 月還沒結束，目前花了 \$4,000，比預算少 \$56,000。$/),
      "沒有項目超支。",
    ]);

    const empty = buildReportInsights(report({ summary: { income: 0, allocated: 0, spent: 0 } as ReportData["summary"], categories: [], transactions: undefined }));
    expect(describeReport(empty, { monthLabel: "2026 年 12 月", inProgress: true })).toEqual(["2026 年 12 月還沒有支出紀錄。"]);
  });
});
