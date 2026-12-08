"use client";

import { useEffect, useMemo, useState } from "react";
import type { useRouter } from "next/navigation";

import { fetchBudgetSuggestions, type BudgetSuggestion } from "@/lib/budgetSuggestion";
import { fetchCategoryUsage, type CategoryUsage } from "@/lib/categoryUsage";
import { fetchBudgetAllocationData, fetchBudgetReferenceData } from "@/lib/data";
import type { BudgetRow, PaymentMethodOption } from "@/lib/types";
import { getTodayInTaipei, shiftMonth, toMonthId } from "@/lib/utils";

import { getErrorMessage } from "../helpers";
import type { CompactGroup, PreviousReference, SetToast, SupabaseBrowserClient } from "../types";

type UseBudgetAllocationDataArgs = {
  supabase: SupabaseBrowserClient;
  router: ReturnType<typeof useRouter>;
  setToast: SetToast;
};

/** Month selection, auth guard, loading of the month's budget data and the derived totals. */
export function useBudgetAllocationData({ supabase, router, setToast }: UseBudgetAllocationDataArgs) {
  const [monthId, setMonthId] = useState(() => toMonthId(getTodayInTaipei()));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [incomeAmount, setIncomeAmount] = useState("0");
  const [rows, setRows] = useState<BudgetRow[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodOption[]>([]);
  const [previousReferenceMap, setPreviousReferenceMap] = useState<Record<string, PreviousReference>>({});
  const [suggestionMap, setSuggestionMap] = useState<Record<string, BudgetSuggestion>>({});
  const [usageMap, setUsageMap] = useState<Record<string, CategoryUsage>>({});

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        router.replace("/login");
      }
    });

    return () => subscription.unsubscribe();
  }, [router, supabase]);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setLoadError(null);

      try {
        const previousMonthId = shiftMonth(monthId, -1);
        const [currentData, previousReferences, suggestions, usage] = await Promise.all([
          fetchBudgetAllocationData(supabase, monthId),
          fetchBudgetReferenceData(supabase, previousMonthId),
          // 建議只是輔助，讀不到就當作沒有建議，不擋整頁載入。
          fetchBudgetSuggestions(supabase, monthId).catch(() => ({})),
          // 使用次數只用來排序與收合，讀不到就照原本順序全部顯示。
          fetchCategoryUsage(supabase, getTodayInTaipei()).catch(() => ({})),
        ]);

        if (!active) {
          return;
        }

        const nextReferenceMap = previousReferences.reduce<Record<string, PreviousReference>>(
          (accumulator, row) => {
            accumulator[row.categoryId] = {
              allocated: row.allocated,
              spent: row.spent,
            };
            return accumulator;
          },
          {},
        );

        setIncomeAmount(String(currentData.income?.amount ?? 0));
        setRows(currentData.budgetRows);
        setPaymentMethods(currentData.paymentMethods);
        setPreviousReferenceMap(nextReferenceMap);
        setSuggestionMap(suggestions);
        setUsageMap(usage);
      } catch (error) {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error && error.message === "AUTH_REQUIRED"
            ? "請先登入，才能查看預算分配。"
            : `載入預算分配失敗：${getErrorMessage(error)}`;

        setLoadError(message);
        setToast({ tone: "error", message });

        if (error instanceof Error && error.message === "AUTH_REQUIRED") {
          router.replace("/login");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      active = false;
    };
  }, [monthId, refreshTick, router, setToast, supabase]);

  const groupedRows = useMemo<CompactGroup[]>(() => {
    const grouped = new Map<string, CompactGroup>();

    rows.forEach((row) => {
      const current = grouped.get(row.categoryGroupId);

      if (current) {
        current.rows.push(row);
        return;
      }

      grouped.set(row.categoryGroupId, {
        groupId: row.categoryGroupId,
        groupName: row.categoryGroupName,
        excludedFromStats: row.excludedFromStats === true,
        rows: [row],
      });
    });

    return Array.from(grouped.values());
  }, [rows]);

  // 上方的合計只算個人的部分；標成「不算進個人統計」的大項（例如公司帳）不加進來。
  const personalRows = useMemo(() => rows.filter((row) => !row.excludedFromStats), [rows]);
  const allocatedTotal = useMemo(() => personalRows.reduce((sum, row) => sum + row.allocated, 0), [personalRows]);
  const suggestedTotal = useMemo(
    () => personalRows.reduce((sum, row) => sum + (suggestionMap[row.categoryId]?.suggested ?? 0), 0),
    [personalRows, suggestionMap],
  );
  const previousSpentTotal = useMemo(
    () => personalRows.reduce((sum, row) => sum + (previousReferenceMap[row.categoryId]?.spent ?? 0), 0),
    [personalRows, previousReferenceMap],
  );
  const unallocated = useMemo(() => Number(incomeAmount || 0) - allocatedTotal, [incomeAmount, allocatedTotal]);

  async function reload() {
    setRefreshTick((value) => value + 1);
  }

  return {
    monthId,
    setMonthId,
    loading,
    loadError,
    incomeAmount,
    setIncomeAmount,
    rows,
    setRows,
    paymentMethods,
    setPaymentMethods,
    previousReferenceMap,
    suggestionMap,
    usageMap,
    groupedRows,
    allocatedTotal,
    unallocated,
    suggestedTotal,
    previousSpentTotal,
    reload,
  };
}
