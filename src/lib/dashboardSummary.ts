// 給外部個人儀表板用的「財務摘要」：本週、上週、本月與各分類的數字。
// 這個檔案只做計算，不連資料庫，方便測試。

import type { Budget, Category, CategoryGroup, Transaction } from "./types";

export type DashboardSummaryCategory = {
  name: string;
  group: string;
  /** 本月分配的預算 */
  budget: number;
  /** 本月已花 */
  spent: number;
  /** 預算減已花；負數代表超支 */
  remaining: number;
  /** 本週已花（週一到週日） */
  weekSpent: number;
};

export type DashboardSummary = {
  /** 這份摘要是以哪一天（台北）為「今天」算的 */
  asOf: string;
  week: { start: string; end: string; spent: number };
  lastWeek: { start: string; end: string; spent: number };
  month: {
    id: string;
    budget: number;
    spent: number;
    remaining: number;
    /** 這個月過了多少比例（今天是第幾天 ÷ 當月天數），0 到 1 */
    elapsedRatio: number;
  };
  categories: DashboardSummaryCategory[];
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** 日期加減天數。只處理 YYYY-MM-DD 字串，不受執行環境時區影響。 */
export function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

/** 該日期所在的一週：週一開始、週日結束。 */
export function weekRange(date: string): { start: string; end: string } {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0＝週日
  const sinceMonday = (weekday + 6) % 7;
  const start = addDays(date, -sinceMonday);
  return { start, end: addDays(start, 6) };
}

/** 該日期所在月份的第一天、下個月第一天（不含）與當月天數。 */
export function monthBounds(date: string): { id: string; start: string; endExclusive: string; days: number } {
  const [year, month] = date.split("-").map(Number);
  const start = `${date.slice(0, 7)}-01`;
  const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { id: date.slice(0, 7), start, endExclusive: next, days };
}

/**
 * 需要向資料庫要哪一段日期的交易：涵蓋本月、本週與上週
 * （月初時上週會落在上個月，月底時本週會跨到下個月）。
 */
export function summaryDateRange(today: string): { start: string; endExclusive: string } {
  const month = monthBounds(today);
  const week = weekRange(today);
  const lastWeekStart = addDays(week.start, -7);
  const weekEndExclusive = addDays(week.end, 1);
  return {
    start: lastWeekStart < month.start ? lastWeekStart : month.start,
    endExclusive: weekEndExclusive > month.endExclusive ? weekEndExclusive : month.endExclusive,
  };
}

type SummaryInput = {
  today: string;
  groups: CategoryGroup[];
  categories: Category[];
  /** 本月的預算列 */
  budgets: Budget[];
  /** summaryDateRange 範圍內的交易（多給也沒關係，會再依日期篩選） */
  transactions: Transaction[];
};

/** 金額欄位理論上都是正整數；遇到壞資料時當成 0，不讓整份摘要變成 NaN。 */
function amountOf(transaction: Transaction): number {
  return Number.isFinite(transaction.amount) ? transaction.amount : 0;
}

export function buildDashboardSummary({ today, groups, categories, budgets, transactions }: SummaryInput): DashboardSummary {
  if (!isDateString(today)) throw new Error(`Invalid date: ${today}`);

  const month = monthBounds(today);
  const week = weekRange(today);
  const lastWeek = { start: addDays(week.start, -7), end: addDays(week.start, -1) };

  const inMonth = (t: Transaction) => t.date >= month.start && t.date < month.endExclusive;
  const inWeek = (t: Transaction) => t.date >= week.start && t.date <= week.end;
  const inLastWeek = (t: Transaction) => t.date >= lastWeek.start && t.date <= lastWeek.end;
  const sum = (list: Transaction[]) => list.reduce((total, t) => total + amountOf(t), 0);

  const monthTransactions = transactions.filter(inMonth);
  const weekTransactions = transactions.filter(inWeek);

  const spentByCategory = new Map<string, number>();
  for (const t of monthTransactions) spentByCategory.set(t.category_id, (spentByCategory.get(t.category_id) ?? 0) + amountOf(t));
  const weekSpentByCategory = new Map<string, number>();
  for (const t of weekTransactions) {
    weekSpentByCategory.set(t.category_id, (weekSpentByCategory.get(t.category_id) ?? 0) + amountOf(t));
  }

  const budgetByCategory = new Map<string, number>();
  for (const budget of budgets) {
    if (budget.month_id !== month.id) continue;
    budgetByCategory.set(budget.category_id, (budgetByCategory.get(budget.category_id) ?? 0) + budget.allocated);
  }

  const groupById = new Map(groups.map((group) => [group.id, group]));
  // 有預算、本月有花、或本週有花的分類都列出來；沒分配預算卻有支出的分類不能漏掉。
  const categoryIds = new Set([...budgetByCategory.keys(), ...spentByCategory.keys(), ...weekSpentByCategory.keys()]);

  const rows = categories
    .filter((category) => categoryIds.has(category.id))
    .map((category) => {
      const group = groupById.get(category.category_group_id);
      const budget = budgetByCategory.get(category.id) ?? 0;
      const spent = spentByCategory.get(category.id) ?? 0;
      return {
        groupOrder: group?.sort_order ?? Number.MAX_SAFE_INTEGER,
        categoryOrder: category.sort_order,
        row: {
          name: category.name,
          group: group?.name ?? "未分組",
          budget,
          spent,
          remaining: budget - spent,
          weekSpent: weekSpentByCategory.get(category.id) ?? 0,
        } satisfies DashboardSummaryCategory,
      };
    })
    .sort((a, b) => a.groupOrder - b.groupOrder || a.categoryOrder - b.categoryOrder)
    .map((entry) => entry.row);

  const monthBudget = [...budgetByCategory.values()].reduce((total, value) => total + value, 0);
  const monthSpent = sum(monthTransactions);
  const dayOfMonth = Number(today.slice(8, 10));

  return {
    asOf: today,
    week: { ...week, spent: sum(weekTransactions) },
    lastWeek: { ...lastWeek, spent: sum(transactions.filter(inLastWeek)) },
    month: {
      id: month.id,
      budget: monthBudget,
      spent: monthSpent,
      remaining: monthBudget - monthSpent,
      elapsedRatio: Math.round((dayOfMonth / month.days) * 1000) / 1000,
    },
    categories: rows,
  };
}
