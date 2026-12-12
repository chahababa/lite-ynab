"use client";

import { useState } from "react";
import { Settings } from "lucide-react";

import type { BudgetRow } from "@/lib/types";

import { BUDGET_SLIDER_STEP, computeBudgetSliderMax } from "../helpers";
import type { CategoryRowHandlers, PreviousReference } from "../types";

type BudgetCategoryRowProps = CategoryRowHandlers & {
  row: BudgetRow;
  previous: PreviousReference;
  pendingKey: string | null;
};

export function BudgetCategoryRow({
  row,
  previous,
  pendingKey,
  openMenuId,
  setOpenMenuId,
  setRows,
  toggleQuickEntry,
  renameCategory,
  deleteCategory,
  scheduleAutoBudgetSave,
  scheduleBudgetSave,
}: BudgetCategoryRowProps) {
  // 拉桿上限在這一列第一次出現時決定，拖拉途中不變，拉起來才不會跳動；
  // 在數字框輸入更大的金額時才往上調。
  const [baseSliderMax] = useState(() =>
    computeBudgetSliderMax([row.allocated, row.autoAmount, row.spent, previous.allocated, previous.spent]),
  );
  const sliderMax = row.allocated > baseSliderMax ? computeBudgetSliderMax([row.allocated]) : baseSliderMax;

  function changeAllocated(nextValue: number) {
    setRows((current) =>
      current.map((item) =>
        item.budgetId === row.budgetId
          ? {
              ...item,
              allocated: nextValue,
              remaining: nextValue + item.carryover - item.spent,
            }
          : item,
      ),
    );
    scheduleBudgetSave(row, nextValue);
  }

  return (
    <div className="rounded-sm bg-surface-container-low px-2 py-2">
    <div
      className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,0.72fr)_minmax(0,0.72fr)_minmax(0,0.82fr)_minmax(0,0.82fr)] items-center gap-2"
    >
      <div className="min-w-0 pl-2">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 break-words text-body-md font-medium text-on-surface">
            {row.categoryName}
          </p>
          <div className="relative shrink-0">
            <button
              type="button"
              className="flex h-7 w-7 items-center justify-center rounded-badge text-on-surface-variant hover:bg-on-surface/5 active:bg-on-surface/10"
              aria-label={`${row.categoryName} 設定`}
              onClick={() => setOpenMenuId((current) => (current === row.categoryId ? null : row.categoryId))}
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
            {openMenuId === row.categoryId ? (
              <div className="absolute right-0 z-20 mt-2 w-40 rounded-md border border-outline bg-surface p-1 shadow-elev-2">
                <button
                  type="button"
                  className="block w-full rounded-sm px-3 py-2 text-left text-body-sm text-on-surface hover:bg-on-surface/5 disabled:opacity-40"
                  onClick={() => void toggleQuickEntry(row)}
                  disabled={pendingKey === `quick-${row.categoryId}`}
                >
                  {row.isQuick ? "移出快速記帳" : "加入快速記帳"}
                </button>
                <button
                  type="button"
                  className="block w-full rounded-sm px-3 py-2 text-left text-body-sm text-on-surface hover:bg-on-surface/5 disabled:opacity-40"
                  onClick={() => void renameCategory(row)}
                  disabled={pendingKey === `rename-${row.categoryId}`}
                >
                  重新命名
                </button>
                <button
                  type="button"
                  className="block w-full rounded-sm px-3 py-2 text-left text-body-sm text-money-expense hover:bg-money-expense/5 disabled:opacity-40"
                  onClick={() => void deleteCategory(row)}
                  disabled={pendingKey === `delete-${row.categoryId}`}
                >
                  {pendingKey === `delete-${row.categoryId}` ? "刪除中" : "刪除該項目"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
        <p className="text-label-sm text-on-surface-variant">
          已支出 ${row.spent.toLocaleString("en-US")}
        </p>
        {row.carryover > 0 ? (
          <p className="text-label-sm text-on-surface-variant">
            含上月結轉 ${row.carryover.toLocaleString("en-US")}
          </p>
        ) : null}
        {pendingKey === row.budgetId ? (
          <p className="text-label-sm text-primary">自動儲存中...</p>
        ) : null}
        {pendingKey === `quick-${row.categoryId}` ? (
          <p className="text-label-sm text-primary">更新快速記帳中...</p>
        ) : null}
        {pendingKey === `auto-${row.categoryId}` ? (
          <p className="text-label-sm text-primary">儲存固定預算中...</p>
        ) : null}
        {pendingKey === `delete-${row.categoryId}` ? (
          <p className="text-label-sm text-money-expense">刪除中...</p>
        ) : null}
      </div>

      <div className="text-center font-mono text-body-sm tabular-nums text-on-surface-variant">
        ${previous.allocated.toLocaleString("en-US")}
      </div>
      <div className="text-center font-mono text-body-sm tabular-nums text-on-surface-variant">
        ${previous.spent.toLocaleString("en-US")}
      </div>

      <input
        inputMode="numeric"
        aria-label={`${row.categoryGroupName} ${row.categoryName} 固定預算`}
        value={String(row.autoAmount)}
        onChange={(event) => {
          const nextValue = Number(event.target.value.replace(/[^\d]/g, "") || 0);
          setRows((current) =>
            current.map((item) =>
              item.categoryId === row.categoryId
                ? { ...item, autoAmount: nextValue, isAuto: nextValue > 0 }
                : item,
            ),
          );
          scheduleAutoBudgetSave(row.categoryId, row.categoryName, nextValue);
        }}
        className="h-9 w-full rounded-xs border border-outline-variant bg-surface px-2 text-center font-mono text-body-md tabular-nums text-on-surface outline-none focus:border-primary focus:border-2"
      />

      <input
        inputMode="numeric"
        aria-label={`${row.categoryGroupName} ${row.categoryName} 本月預算`}
        value={String(row.allocated)}
        onChange={(event) => changeAllocated(Number(event.target.value.replace(/[^\d]/g, "") || 0))}
        className="h-9 w-full rounded-xs border border-outline-variant bg-surface px-2 text-center font-mono text-body-md tabular-nums text-on-surface outline-none focus:border-primary focus:border-2"
      />
    </div>

      {/* 手機上表格要左右捲，拉桿固定貼在畫面左邊、寬度不超過螢幕，不用捲就能拉，旁邊直接顯示目前金額。 */}
      <div className="sticky left-0 mt-2 flex max-w-[calc(100vw-5rem)] items-center gap-3 px-2 lg:max-w-none">
        <input
          type="range"
          min={0}
          max={sliderMax}
          step={BUDGET_SLIDER_STEP}
          value={Math.min(row.allocated, sliderMax)}
          aria-label={`${row.categoryGroupName} ${row.categoryName} 本月預算拉桿`}
          aria-valuetext={`$${row.allocated.toLocaleString("en-US")}`}
          onChange={(event) => changeAllocated(Number(event.target.value))}
          className="h-6 min-w-0 flex-1 cursor-pointer accent-primary transition-opacity duration-m3-short hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
        />
        <span className="shrink-0 text-right font-mono text-label-sm tabular-nums text-on-surface-variant">
          <span className="text-body-sm font-medium text-on-surface">${row.allocated.toLocaleString("en-US")}</span>
          {" / "}${sliderMax.toLocaleString("en-US")}
        </span>
      </div>
    </div>
  );
}
