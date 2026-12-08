import type { SupabaseClient } from "@supabase/supabase-js";

import {
  RECURRING_SELECT,
  buildRecurringTransaction,
  getRecurringStatus,
  shouldRemindToday,
  type RecurringExpense,
  type RecurringMonthTransaction,
  type RecurringRunResult,
} from "./recurringExpenses";
import { monthDateRange } from "./utils";

/** 讀某個月的所有交易（只拿判斷固定費用狀態需要的欄位）。一次最多回 1000 筆，所以分頁。 */
export async function fetchRecurringMonthTransactions(supabase: SupabaseClient, userId: string, monthId: string) {
  const { start, end } = monthDateRange(monthId);
  const rows: RecurringMonthTransaction[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("transactions")
      .select("category_id,amount,source,source_id")
      .eq("user_id", userId)
      .gte("date", start)
      .lt("date", end)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as RecurringMonthTransaction[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

/**
 * 每天跑一次：把到期、還沒記的固定費用記進帳本。
 * - 重複執行是安全的：已經記過的（同一條費用、同一個月）不會再記。
 * - 用 service role 執行，所以每個查詢與寫入都明確帶 userId。
 */
export async function runRecurringExpenses({
  supabase,
  userId: rawUserId,
  today,
}: {
  supabase: SupabaseClient;
  userId: string;
  today: string;
}): Promise<RecurringRunResult> {
  const userId = rawUserId.trim();
  if (!userId) throw new Error("Recurring expenses require explicit tenant scope");
  const result: RecurringRunResult = { posted: [], reminders: [], failed: [] };

  const rulesResult = await supabase
    .from("recurring_expenses")
    .select(RECURRING_SELECT)
    .eq("user_id", userId)
    .eq("enabled", true)
    .order("day_of_month");
  if (rulesResult.error) throw rulesResult.error;
  const rules = (rulesResult.data ?? []) as RecurringExpense[];
  if (rules.length === 0) return result;

  const monthId = today.slice(0, 7);
  const monthTransactions = await fetchRecurringMonthTransactions(supabase, userId, monthId);

  for (const rule of rules) {
    const { status, dueDate, daysOverdue } = getRecurringStatus(rule, monthTransactions, today);
    if (status === "needs_amount") {
      if (shouldRemindToday(daysOverdue)) result.reminders.push({ name: rule.name, amount: rule.amount, date: dueDate });
      continue;
    }
    if (status !== "due") continue;

    const { error } = await supabase.from("transactions").insert({ user_id: userId, ...buildRecurringTransaction(rule, monthId) });
    // 23505：同一條費用這個月已經有一筆（例如另一個請求剛記完），當成已完成。
    if (error && error.code !== "23505") {
      console.error("[recurring-expenses] insert failed", { ruleId: rule.id, code: error.code });
      result.failed.push(rule.name);
      continue;
    }
    if (!error) result.posted.push({ name: rule.name, amount: rule.amount, date: dueDate });
  }
  return result;
}
