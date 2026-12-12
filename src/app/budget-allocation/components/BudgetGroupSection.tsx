"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";

import type { CategoryUsage } from "@/lib/categoryUsage";
import type { BudgetRow } from "@/lib/types";

import { BudgetCategoryRow } from "./BudgetCategoryRow";
import { BudgetGroupMenu } from "./BudgetGroupMenu";
import type { CategoryRowHandlers, CompactGroup, GroupMenuHandlers, PreviousReference } from "../types";

type BudgetGroupSectionProps = {
  group: CompactGroup;
  pendingKey: string | null;
  collapsedGroups: Record<string, boolean>;
  toggleGroup: (groupId: string) => void;
  previousReferenceMap: Record<string, PreviousReference>;
  /** 各項目的使用狀況；讀不到時是空的，所有項目都照原本順序顯示。 */
  usageMap: Record<string, CategoryUsage>;
  groupMenu: GroupMenuHandlers;
  categoryRow: CategoryRowHandlers;
};

export function BudgetGroupSection({
  group,
  pendingKey,
  collapsedGroups,
  toggleGroup,
  previousReferenceMap,
  usageMap,
  groupMenu,
  categoryRow,
}: BudgetGroupSectionProps) {
  const [rareOpen, setRareOpen] = useState(false);

  // 常用的排前面：依最近三個月的使用次數由多到少，次數一樣就維持原本順序。
  const commonRows = group.rows
    .filter((row) => !usageMap[row.categoryId]?.rarelyUsed)
    .sort((a, b) => (usageMap[b.categoryId]?.recentCount ?? 0) - (usageMap[a.categoryId]?.recentCount ?? 0));
  const rareRows = group.rows.filter((row) => usageMap[row.categoryId]?.rarelyUsed);
  const rareAllocated = rareRows.reduce((sum, row) => sum + row.allocated, 0);

  const renderRow = (row: BudgetRow) => (
    <BudgetCategoryRow
      key={row.budgetId}
      row={row}
      previous={previousReferenceMap[row.categoryId] ?? { allocated: 0, spent: 0 }}
      pendingKey={pendingKey}
      {...categoryRow}
    />
  );

  return (
    <section className="rounded-md border border-outline bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-outline px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-badge text-on-surface hover:bg-on-surface/5 active:bg-on-surface/10"
            aria-label={`${group.groupName} ${collapsedGroups[group.groupId] ? "展開" : "收合"}`}
            onClick={() => toggleGroup(group.groupId)}
          >
            {collapsedGroups[group.groupId] ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          <span className="text-title-sm">{group.groupName}</span>
          <span className="rounded-badge bg-secondary-container px-2 py-0.5 text-label-sm text-secondary-on-container">
            {group.rows.length}
          </span>
          {group.excludedFromStats ? (
            <span className="rounded-badge bg-surface-container px-2 py-0.5 text-label-sm text-on-surface-variant">
              不算進個人統計
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <p className="hidden font-mono text-body-sm tabular-nums text-on-surface-variant sm:block">
            ${group.rows.reduce((sum, row) => sum + row.allocated, 0).toLocaleString("en-US")}
          </p>
          <BudgetGroupMenu group={group} pendingKey={pendingKey} {...groupMenu} />
        </div>
      </div>

      {!collapsedGroups[group.groupId] ? (
        <div className="overflow-x-auto p-3">
          <div className="min-w-[760px] lg:min-w-0">
            <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,0.72fr)_minmax(0,0.72fr)_minmax(0,0.82fr)_minmax(0,0.82fr)] gap-2 border-b border-outline pb-2 text-label-sm uppercase tracking-wider text-on-surface-variant">
            <p className="pl-2">小項</p>
            <p className="text-center">上月分配</p>
            <p className="text-center">上月支出</p>
            <p className="text-center">固定預算</p>
            <p className="text-center">本月預算</p>
          </div>

          <div className="space-y-2 pt-2">
            {commonRows.map(renderRow)}
          </div>

          {rareRows.length > 0 ? (
            <div className="mt-3 rounded-sm border border-outline-variant">
              <button
                type="button"
                aria-expanded={rareOpen}
                onClick={() => setRareOpen((value) => !value)}
                className="flex h-10 w-full items-center gap-2 rounded-sm px-3 text-left text-body-sm text-on-surface-variant transition-colors duration-m3-short hover:bg-on-surface/5 active:bg-on-surface/10"
              >
                {rareOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                <span className="font-medium">很少用</span>
                <span className="rounded-badge bg-surface-container-low px-2 py-0.5 text-label-sm">{rareRows.length}</span>
                <span className="text-label-sm">半年沒有記帳的項目</span>
                {rareAllocated > 0 ? (
                  <span className="ml-auto font-mono text-label-sm tabular-nums">
                    本月預算 ${rareAllocated.toLocaleString("en-US")}
                  </span>
                ) : null}
              </button>
              {rareOpen ? <div className="space-y-2 p-2 pt-0">{rareRows.map(renderRow)}</div> : null}
            </div>
          ) : null}
          </div>
          <button
            type="button"
            onClick={() => groupMenu.addCategoryToGroup(group)}
            disabled={pendingKey === `add-${group.groupId}`}
            aria-label={`在 ${group.groupName} 新增小項`}
            className="mt-3 flex h-10 items-center gap-1.5 rounded-badge px-3 text-body-sm font-medium text-primary transition-colors duration-m3-short hover:bg-primary/5 active:bg-primary/10 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            {pendingKey === `add-${group.groupId}` ? "新增中" : "新增小項"}
          </button>
        </div>
      ) : (
        <p className="px-5 py-3 text-body-sm text-on-surface-variant">
          已收合，點左側箭頭可展開查看小項與預算欄位。
        </p>
      )}
    </section>
  );
}
