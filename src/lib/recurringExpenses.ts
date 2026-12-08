/**
 * 固定費用自動記帳的共用規則（排程、設定頁、MCP 都用同一套，才不會各算各的）。
 * - 每條固定費用每個月最多一筆交易：source = 'recurring'、source_id = '<id>:<YYYY-MM>'。
 * - 只處理「這個月」；更早的月份不會自動補記。
 */

export type RecurringAmountMode = "fixed" | "variable";

export type RecurringExpense = {
  id: string;
  name: string;
  amount: number;
  day_of_month: number;
  category_id: string;
  payment_method_id: string;
  /** fixed：到期直接入帳；variable：到期只提醒，確認金額後才入帳 */
  amount_mode: RecurringAmountMode;
  enabled: boolean;
  /** 從哪個月開始記（YYYY-MM） */
  start_month: string;
};

export const RECURRING_SOURCE = "recurring";
export const RECURRING_SELECT = "id,name,amount,day_of_month,category_id,payment_method_id,amount_mode,enabled,start_month";

/** 金額會變的費用到期後每隔幾天提醒一次，直到確認為止。 */
export const RECURRING_REMINDER_INTERVAL_DAYS = 3;

export type RecurringMonthTransaction = {
  category_id: string;
  amount: number;
  source: string | null;
  source_id: string | null;
};

export type RecurringStatus =
  /** 這個月已經由固定費用記過 */
  | "posted"
  /** 已停用 */
  | "paused"
  /** 還沒到開始的月份 */
  | "not_started"
  /** 這個月的日子還沒到 */
  | "upcoming"
  /** 這個月已經有人手動（或別的來源）記過同一筆，不再重複記 */
  | "recorded_elsewhere"
  /** 到期了，金額固定，可以直接入帳 */
  | "due"
  /** 到期了，但金額會變，等使用者確認金額 */
  | "needs_amount";

export function recurringSourceId(id: string, monthId: string) {
  return `${id}:${monthId}`;
}

/** 這個月的入帳日；當月沒有那一天（例如 2 月 31 號）就用當月最後一天。 */
export function recurringDueDate(dayOfMonth: number, monthId: string) {
  const [year, month] = monthId.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${monthId}-${String(Math.min(dayOfMonth, lastDay)).padStart(2, "0")}`;
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * 一條固定費用在 today 所在月份的狀態。
 * monthTransactions 是那個月的所有交易（只需要分類、金額、來源）。
 */
export function getRecurringStatus(
  rule: RecurringExpense,
  monthTransactions: RecurringMonthTransaction[],
  today: string,
): { status: RecurringStatus; dueDate: string; daysOverdue: number } {
  const monthId = today.slice(0, 7);
  const dueDate = recurringDueDate(rule.day_of_month, monthId);
  const daysOverdue = daysBetween(dueDate, today);
  const sourceId = recurringSourceId(rule.id, monthId);
  const done = (status: RecurringStatus) => ({ status, dueDate, daysOverdue });

  if (monthTransactions.some((row) => row.source === RECURRING_SOURCE && row.source_id === sourceId)) return done("posted");
  if (!rule.enabled) return done("paused");
  if (rule.start_month > monthId) return done("not_started");
  if (daysOverdue < 0) return done("upcoming");

  const others = monthTransactions.filter((row) => row.source !== RECURRING_SOURCE && row.category_id === rule.category_id);
  if (rule.amount_mode === "fixed") {
    // 同分類、同金額已經有一筆：當成使用者（或 agent）自己記過了。
    return done(others.some((row) => row.amount === rule.amount) ? "recorded_elsewhere" : "due");
  }
  // 金額會變的：同分類這個月已經有別的來源記過，就不再提醒。
  return done(others.length > 0 ? "recorded_elsewhere" : "needs_amount");
}

/** 金額會變的費用今天該不該提醒：到期當天提醒一次，之後每隔幾天再提醒。 */
export function shouldRemindToday(daysOverdue: number) {
  return daysOverdue >= 0 && daysOverdue % RECURRING_REMINDER_INTERVAL_DAYS === 0;
}

/** 要寫進 transactions 的內容（user_id 由呼叫端決定要不要帶）。 */
export function buildRecurringTransaction(rule: RecurringExpense, monthId: string, amount = rule.amount) {
  const date = recurringDueDate(rule.day_of_month, monthId);
  return {
    date,
    amount,
    category_id: rule.category_id,
    payment_method_id: rule.payment_method_id,
    note: rule.name,
    source: RECURRING_SOURCE,
    source_id: recurringSourceId(rule.id, monthId),
    source_text: `[recurring] ${date} ${rule.name} ${amount}`,
    metadata: { recurring: { ruleId: rule.id, month: monthId, amountMode: rule.amount_mode } },
  };
}

export type RecurringRunResult = {
  posted: { name: string; amount: number; date: string }[];
  reminders: { name: string; amount: number; date: string }[];
  failed: string[];
};

const money = (amount: number) => `$${amount.toLocaleString("en-US")}`;

/** 排程跑完要發的 Telegram 內容；沒有需要通知的事就回 null。 */
export function formatRecurringRunMessage(result: RecurringRunResult): string | null {
  const lines: string[] = [];
  if (result.posted.length > 0) {
    lines.push("【固定費用】已自動記帳：");
    for (const item of result.posted) lines.push(`・${item.name} ${money(item.amount)}（${item.date}）`);
  }
  if (result.reminders.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push("【固定費用】到期了，請到「設定 → 固定費用」填實際金額：");
    for (const item of result.reminders) lines.push(`・${item.name}（上次設定 ${money(item.amount)}，${item.date} 到期）`);
  }
  if (result.failed.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`【固定費用】沒有記成功，明天會再試：${result.failed.join("、")}`);
  }
  return lines.length > 0 ? lines.join("\n") : null;
}
