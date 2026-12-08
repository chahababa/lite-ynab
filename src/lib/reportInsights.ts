// 報表頁「先給結論」用的計算：大筆支出、預算對照、白話結論。
// 只做計算，不連資料庫，方便測試。

import type { ReportBreakdownItem, ReportData, TransactionWithCategory } from "./types";
import { formatCurrency } from "./utils";

/** 單筆達到這個金額、又不是固定費用（房租這類每月都有的），就算「一次性大筆支出」。 */
export const LARGE_EXPENSE_THRESHOLD = 20000;

export function isLargeExpense(transaction: Pick<TransactionWithCategory, "amount" | "source">): boolean {
  return transaction.amount >= LARGE_EXPENSE_THRESHOLD && transaction.source !== "recurring";
}

export type BudgetComparisonRow = ReportBreakdownItem & {
  /** 超出預算的金額；沒超支是 0 */
  overspent: number;
};

export type ReportInsights = {
  spent: number;
  budget: number;
  /** 一次性大筆支出，金額由大到小 */
  largeExpenses: TransactionWithCategory[];
  largeTotal: number;
  /** 扣掉大筆支出後的花費 */
  everydaySpent: number;
  /** 有花錢或有預算的項目：超支多的排前面，其次花得多的排前面 */
  budgetRows: BudgetComparisonRow[];
  /** 沒花錢也沒預算的項目（預設收起來） */
  idleRows: ReportBreakdownItem[];
  overspentRows: BudgetComparisonRow[];
  /** 大筆以外，金額最高的幾筆 */
  topExpenses: TransactionWithCategory[];
};

const TOP_EXPENSE_LIMIT = 5;

export function buildReportInsights(data: ReportData): ReportInsights {
  const transactions = data.transactions ?? [];
  const byAmount = [...transactions].sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date));
  const largeExpenses = byAmount.filter(isLargeExpense);
  const largeTotal = largeExpenses.reduce((sum, item) => sum + item.amount, 0);

  const rows = data.categories.map((item) => ({ ...item, overspent: Math.max(0, item.spent - item.allocated) }));
  const budgetRows = rows
    .filter((item) => item.spent > 0 || item.allocated > 0)
    .sort((a, b) => b.overspent - a.overspent || b.spent - a.spent || a.name.localeCompare(b.name, "zh-Hant"));

  return {
    spent: data.summary.spent,
    budget: data.summary.allocated,
    largeExpenses,
    largeTotal,
    everydaySpent: data.summary.spent - largeTotal,
    budgetRows,
    idleRows: data.categories.filter((item) => item.spent <= 0 && item.allocated <= 0),
    overspentRows: budgetRows.filter((item) => item.overspent > 0),
    topExpenses: byAmount.filter((item) => !isLargeExpense(item)).slice(0, TOP_EXPENSE_LIMIT),
  };
}

/** 最上面那段白話結論，一句一個重點。 */
export function describeReport(insights: ReportInsights, options: { monthLabel: string; inProgress: boolean }): string[] {
  const { spent, budget, largeExpenses, largeTotal, everydaySpent, overspentRows } = insights;
  const lines: string[] = [];

  if (spent <= 0) return [`${options.monthLabel}還沒有支出紀錄。`];

  const versusBudget =
    budget <= 0
      ? "這個月沒有設定預算"
      : spent > budget
        ? `超出預算 ${formatCurrency(spent - budget)}`
        : spent === budget
          ? "剛好等於預算"
          : `比預算少 ${formatCurrency(budget - spent)}`;
  lines.push(
    options.inProgress
      ? `${options.monthLabel}還沒結束，目前花了 ${formatCurrency(spent)}，${versusBudget}。`
      : `${options.monthLabel}花了 ${formatCurrency(spent)}，${versusBudget}。`,
  );

  if (largeExpenses.length > 0) {
    lines.push(
      `其中 ${largeExpenses.length} 筆大筆支出共 ${formatCurrency(largeTotal)}，扣掉後日常花費是 ${formatCurrency(everydaySpent)}。`,
    );
  }

  if (overspentRows.length > 0) {
    const names = overspentRows.slice(0, 3).map((row) => row.name).join("、");
    lines.push(
      overspentRows.length > 3
        ? `有 ${overspentRows.length} 個項目超支，最多的是：${names}。`
        : `超支的項目：${names}。`,
    );
  } else if (budget > 0) {
    lines.push("沒有項目超支。");
  }

  return lines;
}
