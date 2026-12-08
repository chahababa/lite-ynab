import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cronAuth";
import { sendHealthAlertToTelegram } from "@/lib/healthAlert";
import { createMonthlyReportServiceClient } from "@/lib/monthlyExpenseReportServer";
import { formatRecurringRunMessage } from "@/lib/recurringExpenses";
import { runRecurringExpenses } from "@/lib/recurringExpensesServer";
import { getTodayInTaipei } from "@/lib/utils";

export const runtime = "nodejs";

// 每天早上由 GitHub 排程呼叫：把到期、還沒記的固定費用記進帳本，有動作才發 Telegram。
// 重複呼叫是安全的（同一條費用同一個月只會有一筆）。回應只帶筆數，不帶帳務內容。
export async function POST(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const userId = (process.env.LITEYNAB_USER_ID ?? "").trim();
  if (!userId) return NextResponse.json({ ok: false, error: "Not configured" }, { status: 500 });

  let result;
  try {
    result = await runRecurringExpenses({ supabase: createMonthlyReportServiceClient(), userId, today: getTodayInTaipei() });
  } catch (error) {
    console.error("[recurring-expenses] run failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "Run failed" }, { status: 500 });
  }

  let notified = false;
  const message = formatRecurringRunMessage(result);
  if (message) {
    try {
      await sendHealthAlertToTelegram(message);
      notified = true;
    } catch {
      // 帳已經記了，通知失敗不算整體失敗；設定頁看得到這個月記了沒。
    }
  }

  const counts = { posted: result.posted.length, reminders: result.reminders.length, failed: result.failed.length, notified };
  // 有沒記成功的就回 500，讓排程顯示失敗；明天會再試。
  return NextResponse.json({ ok: result.failed.length === 0, ...counts }, { status: result.failed.length === 0 ? 200 : 500 });
}
