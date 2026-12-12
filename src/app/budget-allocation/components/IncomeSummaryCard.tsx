"use client";

import { SUGGESTION_MONTHS } from "@/lib/budgetSuggestion";
import { cn } from "@/lib/utils";

import type { SetState } from "../types";

type IncomeSummaryCardProps = {
  incomeAmount: string;
  setIncomeAmount: SetState<string>;
  saveIncome: () => Promise<void>;
  pendingKey: string | null;
  /** 本月已經分配出去的預算合計（不含「不算進個人統計」的大項） */
  allocatedTotal: number;
  unallocated: number;
  /** 依近幾個月通常的花費算出來的建議預算合計 */
  suggestedTotal: number;
  /** 上個月實際花掉的金額合計 */
  previousSpentTotal: number;
};

const money = (value: number) => `$${value.toLocaleString("en-US")}`;

export function IncomeSummaryCard({
  incomeAmount,
  setIncomeAmount,
  saveIncome,
  pendingKey,
  allocatedTotal,
  unallocated,
  suggestedTotal,
  previousSpentTotal,
}: IncomeSummaryCardProps) {
  const overSuggestion = allocatedTotal - suggestedTotal;

  return (
      <section className="sticky top-3 z-20 rounded-tile border border-outline bg-surface p-4 shadow-card lg:static">
        <label className="block">
        <span className="mb-2 block text-label-md text-on-surface-variant">本月收入</span>
        <div className="flex items-end gap-2">
          <input
            inputMode="numeric"
            value={incomeAmount}
            onChange={(event) => setIncomeAmount(event.target.value.replace(/[^\d]/g, ""))}
            className="h-12 w-full rounded-xs border border-outline-variant bg-surface px-4 text-center font-mono text-body-lg text-on-surface tabular-nums outline-none focus:border-primary focus:border-2 focus:px-[15px]"
          />
          <button
            type="button"
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-badge btn-pop bg-accent px-5 text-body-md font-bold text-accent-on transition-colors duration-m3-short hover:bg-accent-hover disabled:opacity-40"
            onClick={() => void saveIncome()}
            disabled={pendingKey === "income"}
          >
            {pendingKey === "income" ? "儲存中" : "儲存"}
          </button>
        </div>
      </label>

      <dl className="mt-4 grid grid-cols-2 gap-2" data-testid="budget-summary-numbers">
        <div className="rounded-md bg-money-remain-container p-3">
          <dt className="text-label-sm text-on-surface-variant">本月已分配</dt>
          <dd className="mt-1 font-mono text-num-title font-medium text-money-remain tabular-nums">
            {money(allocatedTotal)}
          </dd>
        </div>
        <div
          className={cn(
            "rounded-md p-3",
            unallocated < 0
              ? "bg-money-expense-container"
              : "bg-surface-container",
          )}
        >
          <dt className="text-label-sm text-on-surface-variant">剩餘可分配</dt>
          <dd
            className={cn(
              "mt-1 font-mono text-num-title font-medium tabular-nums",
              unallocated < 0 ? "text-money-expense" : "text-on-surface",
            )}
          >
            {money(unallocated)}
          </dd>
        </div>
        <div className="rounded-md bg-surface-container p-3">
          <dt className="text-label-sm text-on-surface-variant">建議分配</dt>
          <dd className="mt-1 font-mono text-num-title font-medium text-on-surface tabular-nums">
            {money(suggestedTotal)}
          </dd>
        </div>
        <div className="rounded-md bg-surface-container p-3">
          <dt className="text-label-sm text-on-surface-variant">上個月花了</dt>
          <dd className="mt-1 font-mono text-num-title font-medium text-on-surface tabular-nums">
            {money(previousSpentTotal)}
          </dd>
        </div>
      </dl>

      <p className="mt-2 text-body-sm text-on-surface-variant">
        {suggestedTotal > 0
          ? overSuggestion >= 0
            ? `建議分配是近 ${SUGGESTION_MONTHS} 個月通常的花費；本月已分配比建議多 ${money(overSuggestion)}。`
            : `建議分配是近 ${SUGGESTION_MONTHS} 個月通常的花費；本月已分配比建議少 ${money(-overSuggestion)}。`
          : `建議分配是近 ${SUGGESTION_MONTHS} 個月通常的花費；目前紀錄還不夠，算不出建議。`}
      </p>
    </section>
  );
}
