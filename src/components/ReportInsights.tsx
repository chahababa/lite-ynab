"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { getAmbiguousCategoryNames, getCategoryDisplay } from "@/lib/categoryDisplay";
import { LARGE_EXPENSE_THRESHOLD, type BudgetComparisonRow, type ReportInsights } from "@/lib/reportInsights";
import type { PaymentMethodReportItem, TransactionWithCategory } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";

const CARD = "min-w-0 rounded-tile shadow-card border border-outline bg-surface p-5";
const ROW_BUTTON =
  "flex w-full items-center gap-2 rounded-sm text-left transition-colors duration-m3-short hover:bg-on-surface/5 active:bg-on-surface/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary";

const percent = (value: number, total: number) => (total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0);
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

function TransactionRows({ transactions }: { transactions: TransactionWithCategory[] }) {
  return (
    <ul className="divide-y divide-outline">
      {transactions.map((item) => (
        <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <p className="break-words text-body-md">{item.note.trim() || item.categoryName}</p>
            <p className="text-body-sm text-on-surface-variant">
              {shortDate(item.date)} · {item.categoryName} · {item.paymentMethodName}
            </p>
          </div>
          <p className="shrink-0 font-mono text-body-md font-medium tabular-nums">{formatCurrency(item.amount)}</p>
        </li>
      ))}
    </ul>
  );
}

/** 最上面的結論：花了多少、跟預算比如何、大筆支出佔多少。 */
export function ReportHeadline({
  insights,
  lines,
  income,
  changeLabel,
}: {
  insights: ReportInsights;
  lines: string[];
  income: number;
  /** 例如「增加 $2,200（13.8%）」 */
  changeLabel: string;
}) {
  const { spent, budget, largeTotal, everydaySpent } = insights;
  const scale = Math.max(spent, budget, 1);
  const overBudget = budget > 0 && spent > budget;

  return (
    <section aria-labelledby="report-headline-title" className={CARD}>
      <h2 id="report-headline-title" className="text-label-md text-on-surface-variant">這個月的結論</h2>
      <p className={cn("mt-1 break-all font-mono text-num-display font-medium tabular-nums", overBudget ? "text-money-expense" : "text-on-surface")}>
        {formatCurrency(spent)}
      </p>
      <div className="mt-2 space-y-1">
        {lines.map((line) => (
          <p key={line} className="text-body-md">{line}</p>
        ))}
      </div>

      {/* 花費對預算：長條是實際花的（日常＋大筆），直線是預算 */}
      {spent > 0 ? (
        <div className="mt-5" data-testid="report-headline-bar">
          <div className="relative h-5">
            <div className="flex h-full gap-0.5 overflow-hidden rounded-full bg-surface-container" aria-hidden="true">
              <div className="h-full bg-primary" style={{ width: `${percent(everydaySpent, scale)}%` }} />
              {largeTotal > 0 ? <div className="h-full bg-tertiary" style={{ width: `${percent(largeTotal, scale)}%` }} /> : null}
            </div>
            {budget > 0 ? (
              <div
                aria-hidden="true"
                className="absolute -top-1 h-7 w-0.5 rounded-full bg-on-surface"
                style={{ left: `calc(${percent(budget, scale)}% - 1px)` }}
              />
            ) : null}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-on-surface-variant">
            <li className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-primary" aria-hidden="true" />
              日常花費 <span className="font-mono tabular-nums text-on-surface">{formatCurrency(everydaySpent)}</span>
            </li>
            {largeTotal > 0 ? (
              <li className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-tertiary" aria-hidden="true" />
                大筆支出 <span className="font-mono tabular-nums text-on-surface">{formatCurrency(largeTotal)}</span>
              </li>
            ) : null}
            {budget > 0 ? (
              <li className="flex items-center gap-1.5">
                <span className="h-3 w-0.5 rounded-full bg-on-surface" aria-hidden="true" />
                預算 <span className="font-mono tabular-nums text-on-surface">{formatCurrency(budget)}</span>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}

      <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="rounded-md bg-surface-container p-3">
          <dt className="text-label-sm text-on-surface-variant">預算</dt>
          <dd className="mt-1 break-all font-mono text-title-md tabular-nums">{formatCurrency(budget)}</dd>
        </div>
        <div className="rounded-md bg-surface-container p-3">
          <dt className="text-label-sm text-on-surface-variant">收入</dt>
          <dd className="mt-1 break-all font-mono text-title-md tabular-nums">{formatCurrency(income)}</dd>
        </div>
        <div className="col-span-2 rounded-md bg-surface-container p-3 sm:col-span-1">
          <dt className="text-label-sm text-on-surface-variant">跟前一個月比</dt>
          <dd className="mt-1 break-words text-body-md">{changeLabel}</dd>
        </div>
      </dl>
    </section>
  );
}

/** 一次性大筆支出：點開看每一筆是什麼。 */
export function LargeExpenseCard({ insights }: { insights: ReportInsights }) {
  const [open, setOpen] = useState(false);
  if (insights.largeExpenses.length === 0) return null;

  return (
    <section aria-labelledby="report-large-title" className={CARD}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn(ROW_BUTTON, "-m-2 w-[calc(100%+1rem)] p-2")}
      >
        {open ? <ChevronDown className="h-5 w-5 shrink-0" /> : <ChevronRight className="h-5 w-5 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span id="report-large-title" className="block text-title-md">大筆支出 {insights.largeExpenses.length} 筆</span>
          <span className="block text-body-sm text-on-surface-variant">
            單筆 {formatCurrency(LARGE_EXPENSE_THRESHOLD)} 以上、不是固定費用的支出。點開看每一筆。
          </span>
        </span>
        <span className="shrink-0 font-mono text-title-md font-medium tabular-nums">{formatCurrency(insights.largeTotal)}</span>
      </button>
      {open ? (
        <div className="mt-3">
          <TransactionRows transactions={insights.largeExpenses} />
        </div>
      ) : null}
    </section>
  );
}

function BudgetRow({
  row,
  label,
  transactions,
}: {
  row: BudgetComparisonRow;
  label: { primary: string; secondary?: string | null };
  transactions: TransactionWithCategory[];
}) {
  const [open, setOpen] = useState(false);
  const scale = Math.max(row.spent, row.allocated, 1);
  const within = Math.min(row.spent, row.allocated);
  const status =
    row.allocated <= 0
      ? "沒有設定預算"
      : row.overspent > 0
        ? `超支 ${formatCurrency(row.overspent)}`
        : `還剩 ${formatCurrency(row.allocated - row.spent)}`;

  return (
    <li className="py-2">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label.primary}：花了 ${formatCurrency(row.spent)}，預算 ${formatCurrency(row.allocated)}，${status}。點開看明細`}
        onClick={() => setOpen((value) => !value)}
        className={cn(ROW_BUTTON, "items-start p-2")}
      >
        {open ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0" /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 break-words text-body-md font-medium">
              {label.secondary ? <span className="text-label-sm font-normal text-on-surface-variant">{label.secondary} · </span> : null}
              {label.primary}
            </span>
            <span className="shrink-0 font-mono text-body-md tabular-nums">
              {formatCurrency(row.spent)}
              <span className="text-on-surface-variant"> / {formatCurrency(row.allocated)}</span>
            </span>
          </span>
          {/* 藍色：預算內；紅色：超出預算的部分；直線：預算 */}
          <span className="relative mt-2 block h-2.5" aria-hidden="true">
            <span className="flex h-full gap-0.5 overflow-hidden rounded-full bg-surface-container">
              <span className="h-full bg-primary" style={{ width: `${percent(row.allocated > 0 ? within : row.spent, scale)}%` }} />
              {row.allocated > 0 && row.overspent > 0 ? (
                <span className="h-full bg-money-expense" style={{ width: `${percent(row.overspent, scale)}%` }} />
              ) : null}
            </span>
            {row.allocated > 0 ? (
              <span
                className="absolute -top-1 h-[18px] w-0.5 rounded-full bg-on-surface"
                style={{ left: `calc(${percent(row.allocated, scale)}% - 1px)` }}
              />
            ) : null}
          </span>
          <span className={cn("mt-1.5 block text-body-sm", row.overspent > 0 && row.allocated > 0 ? "font-medium text-money-expense" : "text-on-surface-variant")}>
            {status} · {row.transactionCount} 筆
          </span>
        </span>
      </button>
      {open ? (
        <div className="ml-8 mr-2">
          {transactions.length > 0 ? (
            <TransactionRows transactions={transactions} />
          ) : (
            <p className="py-2 text-body-sm text-on-surface-variant">這個月沒有這個項目的交易。</p>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** 每個項目花了多少、預算多少；超支的排最前面，點開看那個項目的每一筆。 */
export function BudgetVsActual({
  insights,
  transactions,
}: {
  insights: ReportInsights;
  transactions: TransactionWithCategory[];
}) {
  const [idleOpen, setIdleOpen] = useState(false);
  const ambiguous = getAmbiguousCategoryNames([...insights.budgetRows, ...insights.idleRows]);

  return (
    <section aria-labelledby="report-budget-title" className={CARD}>
      <h2 id="report-budget-title" className="text-title-md">各項目：花費對預算</h2>
      <p className="mt-1 text-body-sm text-on-surface-variant">
        超支的排在最前面。藍色是預算內、紅色是超出的部分、直線是預算。點任何一項看每一筆。
      </p>
      {insights.budgetRows.length === 0 ? (
        <p className="mt-4 rounded-md bg-surface-container px-4 py-3 text-body-sm text-on-surface-variant">這個月沒有支出資料</p>
      ) : (
        <ul className="mt-3 divide-y divide-outline">
          {insights.budgetRows.map((row) => (
            <BudgetRow
              key={row.id}
              row={row}
              label={getCategoryDisplay(row, ambiguous)}
              transactions={transactions.filter((item) => item.category_id === row.id)}
            />
          ))}
        </ul>
      )}
      {insights.idleRows.length > 0 ? (
        <div className="mt-3 rounded-sm border border-outline-variant">
          <button
            type="button"
            aria-expanded={idleOpen}
            onClick={() => setIdleOpen((value) => !value)}
            className={cn(ROW_BUTTON, "h-10 px-3 text-body-sm text-on-surface-variant")}
          >
            {idleOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            <span className="font-medium">沒有花費也沒有預算的項目</span>
            <span className="rounded-badge bg-surface-container-low px-2 py-0.5 text-label-sm">{insights.idleRows.length}</span>
          </button>
          {idleOpen ? (
            <p className="px-3 pb-3 text-body-sm text-on-surface-variant">
              {insights.idleRows.map((row) => getCategoryDisplay(row, ambiguous).primary).join("、")}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** 大筆以外，金額最高的幾筆。 */
export function TopExpenses({ insights }: { insights: ReportInsights }) {
  if (insights.topExpenses.length === 0) return null;
  return (
    <section aria-labelledby="report-top-title" className={CARD}>
      <h2 id="report-top-title" className="text-title-md">
        {insights.largeExpenses.length > 0 ? "其他最大的幾筆" : "最大的幾筆支出"}
      </h2>
      <div className="mt-2">
        <TransactionRows transactions={insights.topExpenses} />
      </div>
    </section>
  );
}

/** 支付方式：只列有花錢的，長條是占比。 */
export function PaymentBars({ paymentMethods }: { paymentMethods: PaymentMethodReportItem[] }) {
  const used = paymentMethods.filter((item) => item.spent > 0);
  return (
    <section aria-labelledby="report-payment-title" className={CARD}>
      <h2 id="report-payment-title" className="text-title-md">支付方式</h2>
      {used.length === 0 ? (
        <p className="mt-4 rounded-md bg-surface-container px-4 py-3 text-body-sm text-on-surface-variant">本期間沒有支付方式統計</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {used.map((item) => (
            <li key={item.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="min-w-0 break-words text-body-md">{item.name}</span>
                <span className="shrink-0 font-mono text-body-md tabular-nums">
                  {formatCurrency(item.spent)}
                  <span className="text-on-surface-variant"> · {Math.round(item.share * 100)}%</span>
                </span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-container" aria-hidden="true">
                <div className="h-full rounded-full bg-primary" style={{ width: `${percent(item.share, 1)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
