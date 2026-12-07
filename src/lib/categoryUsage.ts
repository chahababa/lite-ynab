import type { SupabaseClient } from "@supabase/supabase-js";

// 排序看最近幾天的使用次數（約三個月）。
export const RECENT_USAGE_DAYS = 90;
// 超過這麼多天沒有任何一筆交易，就算「很少用」（約半年）。
export const RARELY_USED_DAYS = 180;

export type CategoryUsage = {
  /** 最近三個月的交易筆數 */
  recentCount: number;
  /** 半年內沒有任何交易，而且不是這半年內才新增的項目 */
  rarelyUsed: boolean;
};

type UsageCategory = { id: string; created_at: string };
type UsageTransaction = { date: string; category_id: string };

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * 算出每個項目的使用狀況。只有出現在 categories 裡的項目才會有結果；
 * 畫面上查不到結果的項目（例如剛新增的）一律當作一般項目，不會被收起來。
 */
export function computeCategoryUsage(
  categories: UsageCategory[],
  transactions: UsageTransaction[],
  today: string,
): Record<string, CategoryUsage> {
  const recentSince = shiftDate(today, -RECENT_USAGE_DAYS);
  const rareSince = shiftDate(today, -RARELY_USED_DAYS);
  const recentCount = new Map<string, number>();
  const usedWithinRareWindow = new Set<string>();

  for (const transaction of transactions) {
    if (transaction.date >= rareSince) usedWithinRareWindow.add(transaction.category_id);
    if (transaction.date >= recentSince) {
      recentCount.set(transaction.category_id, (recentCount.get(transaction.category_id) ?? 0) + 1);
    }
  }

  const usage: Record<string, CategoryUsage> = {};
  for (const category of categories) {
    const createdRecently = category.created_at.slice(0, 10) >= rareSince;
    usage[category.id] = {
      recentCount: recentCount.get(category.id) ?? 0,
      rarelyUsed: !usedWithinRareWindow.has(category.id) && !createdRecently,
    };
  }
  return usage;
}

export async function fetchCategoryUsage(
  supabase: SupabaseClient,
  today: string,
): Promise<Record<string, CategoryUsage>> {
  const categoriesResult = await supabase.from("categories").select("id,created_at");
  if (categoriesResult.error) throw categoriesResult.error;

  const transactions: UsageTransaction[] = [];
  const pageSize = 1000;

  // Supabase 一次最多回 1000 筆，分頁讀完才不會漏算。
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("transactions")
      .select("date,category_id")
      .gte("date", shiftDate(today, -RARELY_USED_DAYS))
      .order("date", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    transactions.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return computeCategoryUsage(categoriesResult.data ?? [], transactions, today);
}
