// 每日健康檢查：備份排程或刷卡通知收信出問題時，用 Telegram 通知本人。
// 訊息只帶狀態代碼與日期，不帶任何交易內容、金鑰或供應商回傳的原始訊息。
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const BACKUP_STATUSES = ["success", "failure", "cancelled", "skipped"] as const;
export type BackupStatus = (typeof BACKUP_STATUSES)[number];

export type CtbcBatchHealthRow = {
  slot_date: string;
  status: string;
  error_code: string | null;
  last_success_at: string | null;
};

const DAY_MS = 86_400_000;

/** 台北時區的今天（YYYY-MM-DD）。 */
export function taipeiDate(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function shortDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

/**
 * 依備份排程結果與最近的刷卡收信批次，列出需要通知的問題。沒有問題回傳空陣列。
 * `ctbcBatches` 傳 null 代表沒有啟用刷卡收信，不檢查。
 */
export function evaluateHealth({ backupStatus, ctbcBatches, today }: {
  backupStatus: BackupStatus | null;
  ctbcBatches: CtbcBatchHealthRow[] | null;
  today: string;
}): string[] {
  const problems: string[] = [];

  if (backupStatus === "failure" || backupStatus === "cancelled") {
    problems.push(
      `每日備份沒有完成（排程結果：${backupStatus}）。之後每天的備份都會暫停，直到人工重跑。`,
    );
  }

  if (ctbcBatches) {
    const yesterday = shiftDate(today, -1);
    const closed = ctbcBatches
      .filter((batch) => batch.slot_date < today)
      .sort((a, b) => (a.slot_date < b.slot_date ? 1 : -1));
    const latest = closed[0];
    if (latest) {
      if (latest.slot_date < yesterday) {
        problems.push(
          `刷卡通知收信在 ${shortDate(yesterday)} 沒有執行（最後一次是 ${shortDate(latest.slot_date)}）。`,
        );
      } else if (!latest.last_success_at) {
        problems.push(
          `刷卡通知收信在 ${shortDate(latest.slot_date)} 失敗（${latest.error_code ?? latest.status}）。收信只回看三天，請盡快處理。`,
        );
      }
    }
  }

  return problems;
}

export function formatHealthAlert(problems: string[]): string {
  return ["⚠️ lite-ynab 每日檢查發現問題", ...problems.map((problem) => `• ${problem}`)].join("\n");
}

function createServiceClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** 讀本人最近幾天的刷卡收信批次狀態（只讀狀態欄位，不讀刷卡明細）。 */
export async function fetchRecentCtbcBatches({ userId: rawUserId, supabase: client }: {
  userId: string;
  supabase?: SupabaseClient;
}): Promise<CtbcBatchHealthRow[]> {
  const userId = rawUserId?.trim();
  if (!userId) throw new Error("Missing LITEYNAB_USER_ID; health check requires explicit tenant scope");
  const supabase = client ?? createServiceClient();
  const result = await supabase
    .from("ctbc_batches")
    .select("slot_date, status, error_code, last_success_at")
    .eq("user_id", userId)
    .order("slot_date", { ascending: false })
    .limit(5);
  if (result.error) throw new Error("Failed to read CTBC batch health");
  return (result.data ?? []) as CtbcBatchHealthRow[];
}

export async function sendHealthAlertToTelegram(text: string, { timeoutMs = 30_000 }: { timeoutMs?: number } = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");

  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`Telegram health alert send failed: ${response.status}`);
}
