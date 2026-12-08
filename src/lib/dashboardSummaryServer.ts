import type { SupabaseClient } from "@supabase/supabase-js";

import { buildDashboardSummary, monthBounds, summaryDateRange, type DashboardSummary } from "./dashboardSummary";
import { createMonthlyReportServiceClient } from "./monthlyExpenseReportServer";
import { personalCollections } from "./personalStats";
import type { Budget, Category, CategoryGroup, Transaction } from "./types";
import { getTodayInTaipei } from "./utils";

/**
 * 讀取財務摘要需要的資料並算出結果。只做查詢（select），不寫入任何資料。
 * 用 service role 讀取時一定要帶明確的 userId，每一個查詢都以它篩選。
 */
export async function fetchDashboardSummary({
  userId: rawUserId,
  supabase = createMonthlyReportServiceClient(),
  today = getTodayInTaipei(),
}: {
  userId: string;
  supabase?: SupabaseClient;
  today?: string;
}): Promise<DashboardSummary> {
  const userId = rawUserId.trim();
  if (!userId) throw new Error("Dashboard summary requires explicit tenant scope");

  const month = monthBounds(today);
  const range = summaryDateRange(today);

  const [groupsResult, categoriesResult, budgetsResult, transactionsResult] = await Promise.all([
    supabase.from("category_groups").select("*").eq("user_id", userId).order("sort_order"),
    supabase.from("categories").select("*").eq("user_id", userId).order("sort_order"),
    supabase.from("budgets").select("*").eq("user_id", userId).eq("month_id", month.id),
    supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .gte("date", range.start)
      .lt("date", range.endExclusive),
  ]);

  for (const result of [groupsResult, categoriesResult, budgetsResult, transactionsResult]) {
    if (result.error) throw result.error;
  }

  // 「不算進個人統計」的大項（例如公司帳）不放進摘要。
  const personal = personalCollections({
    groups: (groupsResult.data ?? []) as CategoryGroup[],
    categories: (categoriesResult.data ?? []) as Category[],
    budgets: (budgetsResult.data ?? []) as Budget[],
    transactions: (transactionsResult.data ?? []) as Transaction[],
  });
  return buildDashboardSummary({ today, ...personal });
}
