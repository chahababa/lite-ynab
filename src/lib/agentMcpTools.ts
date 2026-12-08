import type { SupabaseClient } from "@supabase/supabase-js";

import { isValidMonthId } from "./cronAuth";
import {
  RECURRING_SELECT,
  getRecurringStatus,
  type RecurringExpense,
  type RecurringStatus,
} from "./recurringExpenses";
import { fetchRecurringMonthTransactions } from "./recurringExpensesServer";
import { getTodayInTaipei, monthDateRange, toMonthId } from "./utils";

/**
 * 給外部 AI agent 用的工具（透過 /api/mcp）。
 * - 每個查詢與寫入都用明確的 userId 篩選（service role 不受 RLS 保護，不能省）。
 * - agent 記的帳沿用既有的 source = 'hermes'，不需要改資料庫結構；
 *   修改也只限 agent 自己記的帳，不能動手記或刷卡匯入的交易。
 * - 固定費用（每月自動記帳的設定）可以查、新增、修改、暫停，不能刪除。
 * - 刻意沒有刪除交易、改分類的工具。
 */

export type AgentToolContext = { supabase: SupabaseClient; userId: string; today?: string };

/** 輸入有問題（找不到分類、金額不對…）時丟這個，訊息會原樣回給 agent。 */
export class AgentToolError extends Error {}

type JsonSchema = Record<string, unknown>;
export type AgentTool = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  readOnly: boolean;
  run: (args: Record<string, unknown>, context: AgentToolContext) => Promise<unknown>;
};

type CategoryRow = { id: string; name: string; category_groups?: { name: string | null } | { name: string | null }[] | null };
type Option = { id: string; name: string; label: string };

const AGENT_SOURCE = "hermes";
const SOURCE_ID_PREFIX = "mcp:";
const TRANSACTION_SELECT =
  "id,date,amount,note,source,source_id,category_id,payment_method_id,categories(name,category_groups(name)),payment_methods(name)";

function normalize(value: string) {
  return value.replace(/\s+/g, "").replace(/[／>]/g, "/").toLocaleLowerCase("zh-TW");
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

async function loadOptions({ supabase, userId }: AgentToolContext) {
  const [categoriesResult, paymentMethodsResult] = await Promise.all([
    supabase.from("categories").select("id,name,category_groups(name)").eq("user_id", userId).order("sort_order"),
    supabase.from("payment_methods").select("id,name").eq("user_id", userId).order("sort_order"),
  ]);
  if (categoriesResult.error) throw categoriesResult.error;
  if (paymentMethodsResult.error) throw paymentMethodsResult.error;

  const categories: Option[] = ((categoriesResult.data ?? []) as CategoryRow[]).map((row) => {
    const groupName = one(row.category_groups)?.name;
    return { id: row.id, name: row.name, label: groupName ? `${groupName}/${row.name}` : row.name };
  });
  const paymentMethods: Option[] = ((paymentMethodsResult.data ?? []) as { id: string; name: string }[]).map((row) => ({
    id: row.id,
    name: row.name,
    label: row.name,
  }));
  return { categories, paymentMethods };
}

function resolveOption(options: Option[], requested: string, kind: string): Option {
  const wanted = normalize(requested);
  const byLabel = options.filter((option) => normalize(option.label) === wanted);
  if (byLabel.length === 1) return byLabel[0];
  const byName = options.filter((option) => normalize(option.name) === wanted);
  if (byName.length === 1) return byName[0];
  if (byName.length > 1) {
    throw new AgentToolError(`${kind}「${requested}」有多個同名，請用「大項/小項」指定：${byName.map((o) => o.label).join("、")}`);
  }
  throw new AgentToolError(`找不到${kind}「${requested}」。請先用 list_options 查可用的名稱。`);
}

function text(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new AgentToolError(`${key} 必須是文字`);
  return value.trim() || undefined;
}

function requiredText(args: Record<string, unknown>, key: string): string {
  const value = text(args, key);
  if (!value) throw new AgentToolError(`缺少 ${key}`);
  return value;
}

function amountArg(args: Record<string, unknown>, key: string, { allowZero }: { allowZero: boolean }): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || (!allowZero && value === 0) || value > 100_000_000) {
    throw new AgentToolError(`${key} 必須是${allowZero ? "不小於 0" : "大於 0"} 的整數（新台幣元）`);
  }
  return value;
}

function dateArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = text(args, key);
  if (value === undefined) return undefined;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new AgentToolError(`${key} 必須是 YYYY-MM-DD 格式的有效日期`);
  }
  return value;
}

function monthArg(args: Record<string, unknown>, context: AgentToolContext): string {
  const value = text(args, "month");
  if (value === undefined) return toMonthId(context.today ?? getTodayInTaipei());
  if (!isValidMonthId(value)) throw new AgentToolError("month 必須是 YYYY-MM 格式");
  return value;
}

type TransactionRow = {
  id: string;
  date: string;
  amount: number;
  note: string | null;
  source: string | null;
  source_id: string | null;
  categories?: { name: string | null; category_groups?: { name: string | null } | { name: string | null }[] | null } | unknown[] | null;
  payment_methods?: { name: string | null } | { name: string | null }[] | null;
};

function publicTransaction(row: TransactionRow) {
  const category = one(row.categories as never) as { name: string | null; category_groups?: unknown } | null;
  const groupName = (one(category?.category_groups as never) as { name: string | null } | null)?.name;
  return {
    id: row.id,
    date: row.date,
    amount: row.amount,
    category: category?.name ? (groupName ? `${groupName}/${category.name}` : category.name) : null,
    paymentMethod: one(row.payment_methods)?.name ?? null,
    note: row.note ?? "",
    /** true 表示這筆是 agent 記的，可以用 update_transaction 修改 */
    editableByAgent: row.source === AGENT_SOURCE,
    dedupeKey: row.source_id?.startsWith(SOURCE_ID_PREFIX) ? row.source_id.slice(SOURCE_ID_PREFIX.length) : null,
  };
}

async function findBySourceId({ supabase, userId }: AgentToolContext, sourceId: string) {
  const { data, error } = await supabase
    .from("transactions")
    .select(TRANSACTION_SELECT)
    .eq("user_id", userId)
    .eq("source", AGENT_SOURCE)
    .eq("source_id", sourceId)
    .maybeSingle();
  if (error) throw error;
  return (data as TransactionRow | null) ?? null;
}

const listOptions: AgentTool = {
  name: "list_options",
  description: "列出可用的分類（大項/小項）與付款方式。記帳或改預算前先查，名稱要完全一致。",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  readOnly: true,
  async run(_args, context) {
    const { categories, paymentMethods } = await loadOptions(context);
    return { categories: categories.map((c) => c.label), paymentMethods: paymentMethods.map((p) => p.label) };
  },
};

const addTransaction: AgentTool = {
  name: "add_transaction",
  description:
    "記一筆支出。已經設在「固定費用」裡的項目（用 list_fixed_expenses 查）由系統自動記，不要用這個工具重複記。其他週期性的支出請一定帶 dedupeKey，例如 netflix-2026-12；同一個 dedupeKey 只會記一次，重複呼叫會回傳已存在的那一筆而不會重複記帳。",
  inputSchema: {
    type: "object",
    properties: {
      amount: { type: "integer", minimum: 1, description: "金額（新台幣元，正整數）" },
      category: { type: "string", description: "分類名稱，建議用「大項/小項」，以 list_options 回傳的為準" },
      paymentMethod: { type: "string", description: "付款方式名稱，以 list_options 回傳的為準" },
      date: { type: "string", description: "交易日期 YYYY-MM-DD；不填就是今天（台北時間）" },
      note: { type: "string", description: "備註，例如「12 月房租」" },
      dedupeKey: { type: "string", description: "防重複用的編號，同一筆費用每次都用同一個" },
    },
    required: ["amount", "category", "paymentMethod"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const amount = amountArg(args, "amount", { allowZero: false });
    if (amount === undefined) throw new AgentToolError("缺少 amount");
    const date = dateArg(args, "date") ?? context.today ?? getTodayInTaipei();
    const note = text(args, "note") ?? "";
    const dedupeKey = text(args, "dedupeKey");
    if (dedupeKey && dedupeKey.length > 120) throw new AgentToolError("dedupeKey 太長（最多 120 字）");
    const sourceId = dedupeKey ? `${SOURCE_ID_PREFIX}${dedupeKey}` : null;

    if (sourceId) {
      const existing = await findBySourceId(context, sourceId);
      if (existing) return { created: false, duplicate: true, transaction: publicTransaction(existing) };
    }

    const { categories, paymentMethods } = await loadOptions(context);
    const category = resolveOption(categories, requiredText(args, "category"), "分類");
    const paymentMethod = resolveOption(paymentMethods, requiredText(args, "paymentMethod"), "付款方式");

    const { data, error } = await context.supabase
      .from("transactions")
      .insert({
        user_id: context.userId,
        date,
        amount,
        category_id: category.id,
        payment_method_id: paymentMethod.id,
        note,
        source: AGENT_SOURCE,
        source_id: sourceId,
        source_text: `[mcp] ${date} ${category.label} ${amount} ${paymentMethod.label} ${note}`.trim(),
        metadata: { mcp: { tool: "add_transaction", dedupeKey: dedupeKey ?? null } },
      })
      .select(TRANSACTION_SELECT)
      .single();

    if (error) {
      // 兩個請求同時進來時，資料庫的唯一性規則會擋下第二筆；回傳先記成功的那一筆。
      if (error.code === "23505" && sourceId) {
        const existing = await findBySourceId(context, sourceId);
        if (existing) return { created: false, duplicate: true, transaction: publicTransaction(existing) };
      }
      throw error;
    }
    return { created: true, duplicate: false, transaction: publicTransaction(data as TransactionRow) };
  },
};

const updateTransaction: AgentTool = {
  name: "update_transaction",
  description:
    "修改一筆「agent 自己記的」交易（list_transactions 裡 editableByAgent 為 true 的）。用 transactionId 或 dedupeKey 指定，只填要改的欄位。不能修改手動記帳或刷卡匯入的交易，也不能刪除。",
  inputSchema: {
    type: "object",
    properties: {
      transactionId: { type: "string" },
      dedupeKey: { type: "string" },
      amount: { type: "integer", minimum: 1 },
      category: { type: "string" },
      paymentMethod: { type: "string" },
      date: { type: "string", description: "YYYY-MM-DD" },
      note: { type: "string" },
    },
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const transactionId = text(args, "transactionId");
    const dedupeKey = text(args, "dedupeKey");
    if (!transactionId && !dedupeKey) throw new AgentToolError("請用 transactionId 或 dedupeKey 指定要改哪一筆");

    const updates: Record<string, unknown> = {};
    const amount = amountArg(args, "amount", { allowZero: false });
    if (amount !== undefined) updates.amount = amount;
    const date = dateArg(args, "date");
    if (date !== undefined) updates.date = date;
    if (typeof args.note === "string") updates.note = args.note.trim();
    const categoryName = text(args, "category");
    const paymentMethodName = text(args, "paymentMethod");
    if (categoryName || paymentMethodName) {
      const { categories, paymentMethods } = await loadOptions(context);
      if (categoryName) updates.category_id = resolveOption(categories, categoryName, "分類").id;
      if (paymentMethodName) updates.payment_method_id = resolveOption(paymentMethods, paymentMethodName, "付款方式").id;
    }
    if (Object.keys(updates).length === 0) throw new AgentToolError("沒有要修改的欄位");

    let query = context.supabase.from("transactions").update(updates).eq("user_id", context.userId).eq("source", AGENT_SOURCE);
    query = transactionId ? query.eq("id", transactionId) : query.eq("source_id", `${SOURCE_ID_PREFIX}${dedupeKey}`);
    const { data, error } = await query.select(TRANSACTION_SELECT);
    if (error) throw error;
    const rows = (data ?? []) as TransactionRow[];
    if (rows.length === 0) throw new AgentToolError("找不到這筆交易，或它不是 agent 記的（不能修改）。");
    return { updated: true, transaction: publicTransaction(rows[0]) };
  },
};

const listTransactions: AgentTool = {
  name: "list_transactions",
  description: "查交易，預設是本月。可用來確認某筆固定費用這個月記了沒。最多回 100 筆，新的在前。",
  inputSchema: {
    type: "object",
    properties: {
      from: { type: "string", description: "起始日期 YYYY-MM-DD（含）；不填是本月 1 號" },
      to: { type: "string", description: "結束日期 YYYY-MM-DD（含）；不填是今天" },
      category: { type: "string", description: "只看某個分類" },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
    additionalProperties: false,
  },
  readOnly: true,
  async run(args, context) {
    const today = context.today ?? getTodayInTaipei();
    const from = dateArg(args, "from") ?? `${toMonthId(today)}-01`;
    const to = dateArg(args, "to") ?? today;
    const limitValue = args.limit;
    const limit = typeof limitValue === "number" && Number.isInteger(limitValue) ? Math.min(100, Math.max(1, limitValue)) : 50;

    let query = context.supabase
      .from("transactions")
      .select(TRANSACTION_SELECT)
      .eq("user_id", context.userId)
      .gte("date", from)
      .lte("date", to);
    const categoryName = text(args, "category");
    if (categoryName) {
      const { categories } = await loadOptions(context);
      query = query.eq("category_id", resolveOption(categories, categoryName, "分類").id);
    }
    const { data, error } = await query.order("date", { ascending: false }).order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    const rows = (data ?? []) as TransactionRow[];
    return { from, to, count: rows.length, transactions: rows.map(publicTransaction) };
  },
};

async function sumSpentByCategory(context: AgentToolContext, month: string) {
  const { start, end } = monthDateRange(month);
  const spent = new Map<string, number>();
  const pageSize = 1000;
  // Supabase 一次最多回 1000 筆，分頁讀完才不會漏算。
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await context.supabase
      .from("transactions")
      .select("category_id,amount")
      .eq("user_id", context.userId)
      .gte("date", start)
      .lt("date", end)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const row of (data ?? []) as { category_id: string; amount: number }[]) {
      spent.set(row.category_id, (spent.get(row.category_id) ?? 0) + row.amount);
    }
    if (!data || data.length < pageSize) break;
  }
  return spent;
}

const getMonthSummary: AgentTool = {
  name: "get_month_summary",
  description: "某個月各分類的預算、已花、剩餘，以及當月收入。預設是本月。",
  inputSchema: {
    type: "object",
    properties: { month: { type: "string", description: "YYYY-MM；不填是本月" } },
    additionalProperties: false,
  },
  readOnly: true,
  async run(args, context) {
    const month = monthArg(args, context);
    const [{ categories }, budgetsResult, incomeResult, spent] = await Promise.all([
      loadOptions(context),
      context.supabase.from("budgets").select("category_id,allocated").eq("user_id", context.userId).eq("month_id", month),
      context.supabase.from("monthly_incomes").select("amount").eq("user_id", context.userId).eq("month_id", month).maybeSingle(),
      sumSpentByCategory(context, month),
    ]);
    if (budgetsResult.error) throw budgetsResult.error;
    if (incomeResult.error) throw incomeResult.error;

    const allocated = new Map(
      ((budgetsResult.data ?? []) as { category_id: string; allocated: number }[]).map((row) => [row.category_id, row.allocated]),
    );
    const rows = categories
      .map((category) => {
        const budget = allocated.get(category.id) ?? 0;
        const used = spent.get(category.id) ?? 0;
        return { category: category.label, budget, spent: used, remaining: budget - used };
      })
      .filter((row) => row.budget > 0 || row.spent > 0);

    return {
      month,
      income: (incomeResult.data as { amount: number } | null)?.amount ?? 0,
      totalBudget: rows.reduce((sum, row) => sum + row.budget, 0),
      totalSpent: rows.reduce((sum, row) => sum + row.spent, 0),
      categories: rows,
    };
  },
};

const setBudget: AgentTool = {
  name: "set_budget",
  description: "設定某個分類在某個月的預算金額（整個覆蓋，不是加減）。預設是本月。回傳修改前後的金額。",
  inputSchema: {
    type: "object",
    properties: {
      category: { type: "string", description: "分類名稱，建議用「大項/小項」" },
      amount: { type: "integer", minimum: 0, description: "新的預算金額（新台幣元）" },
      month: { type: "string", description: "YYYY-MM；不填是本月" },
    },
    required: ["category", "amount"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const amount = amountArg(args, "amount", { allowZero: true });
    if (amount === undefined) throw new AgentToolError("缺少 amount");
    const month = monthArg(args, context);
    const { categories } = await loadOptions(context);
    const category = resolveOption(categories, requiredText(args, "category"), "分類");

    const previousResult = await context.supabase
      .from("budgets")
      .select("allocated")
      .eq("user_id", context.userId)
      .eq("month_id", month)
      .eq("category_id", category.id)
      .maybeSingle();
    if (previousResult.error) throw previousResult.error;

    const { error } = await context.supabase
      .from("budgets")
      .upsert(
        { user_id: context.userId, month_id: month, category_id: category.id, allocated: amount },
        { onConflict: "user_id,month_id,category_id" },
      );
    if (error) throw error;

    return {
      month,
      category: category.label,
      previousBudget: (previousResult.data as { allocated: number } | null)?.allocated ?? 0,
      budget: amount,
    };
  },
};

const RECURRING_STATUS_TEXT: Record<RecurringStatus, string> = {
  posted: "這個月已自動記帳",
  paused: "已暫停",
  not_started: "還沒到開始的月份",
  upcoming: "這個月還沒到期",
  recorded_elsewhere: "這個月已經有人記過同一筆，不會再自動記",
  due: "已到期，下次排程（每天早上）會自動記",
  needs_amount: "已到期，金額會變，等使用者在固定費用頁確認金額",
};

function publicFixedExpense(rule: RecurringExpense, options: { categories: Option[]; paymentMethods: Option[] }) {
  return {
    name: rule.name,
    amount: rule.amount,
    dayOfMonth: rule.day_of_month,
    category: options.categories.find((c) => c.id === rule.category_id)?.label ?? null,
    paymentMethod: options.paymentMethods.find((p) => p.id === rule.payment_method_id)?.label ?? null,
    amountMode: rule.amount_mode,
    enabled: rule.enabled,
    startMonth: rule.start_month,
  };
}

const listFixedExpenses: AgentTool = {
  name: "list_fixed_expenses",
  description:
    "列出「固定費用」設定（每月到期由系統自動記帳，例如房租），以及每一條這個月的狀態。固定費用由系統自動記，agent 不需要、也不應該再用 add_transaction 重複記。",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  readOnly: true,
  async run(_args, context) {
    const today = context.today ?? getTodayInTaipei();
    const [options, rulesResult, monthTransactions] = await Promise.all([
      loadOptions(context),
      context.supabase.from("recurring_expenses").select(RECURRING_SELECT).eq("user_id", context.userId).order("day_of_month"),
      fetchRecurringMonthTransactions(context.supabase, context.userId, toMonthId(today)),
    ]);
    if (rulesResult.error) throw rulesResult.error;
    const rules = (rulesResult.data ?? []) as RecurringExpense[];
    return {
      month: toMonthId(today),
      fixedExpenses: rules.map((rule) => {
        const { status, dueDate } = getRecurringStatus(rule, monthTransactions, today);
        return { ...publicFixedExpense(rule, options), thisMonth: { status, dueDate, text: RECURRING_STATUS_TEXT[status] } };
      }),
    };
  },
};

const saveFixedExpense: AgentTool = {
  name: "save_fixed_expense",
  description:
    "新增或修改一條固定費用，用 name 指定（名稱已存在就是修改，只填要改的欄位；不存在就是新增，必須填 amount、dayOfMonth、category、paymentMethod）。改金額只影響之後的月份，已經記的帳不會變。要暫停就設 enabled 為 false。不能刪除。",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "固定費用的名稱，例如「房租」" },
      newName: { type: "string", description: "要改名時填新的名稱" },
      amount: { type: "integer", minimum: 1, description: "每月金額（新台幣元）" },
      dayOfMonth: { type: "integer", minimum: 1, maximum: 31, description: "每月幾號入帳；當月沒有那一天就用月底" },
      category: { type: "string", description: "分類名稱，建議用「大項/小項」" },
      paymentMethod: { type: "string", description: "付款方式名稱" },
      amountMode: { type: "string", enum: ["fixed", "variable"], description: "fixed：到期直接記；variable：到期只提醒，使用者確認金額才記" },
      enabled: { type: "boolean", description: "false 表示暫停" },
      startMonth: { type: "string", description: "新增時從哪個月開始記（YYYY-MM）；不填是本月" },
    },
    required: ["name"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const name = requiredText(args, "name");
    if (name.length > 60) throw new AgentToolError("name 太長（最多 60 字）");
    const newName = text(args, "newName");
    if (newName && newName.length > 60) throw new AgentToolError("newName 太長（最多 60 字）");
    const amount = amountArg(args, "amount", { allowZero: false });
    const day = args.dayOfMonth;
    if (day !== undefined && day !== null && (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > 31)) {
      throw new AgentToolError("dayOfMonth 必須是 1 到 31 的整數");
    }
    const mode = text(args, "amountMode");
    if (mode !== undefined && mode !== "fixed" && mode !== "variable") throw new AgentToolError("amountMode 只能是 fixed 或 variable");
    if (args.enabled !== undefined && args.enabled !== null && typeof args.enabled !== "boolean") {
      throw new AgentToolError("enabled 必須是 true 或 false");
    }
    const startMonth = text(args, "startMonth");
    if (startMonth !== undefined && !isValidMonthId(startMonth)) throw new AgentToolError("startMonth 必須是 YYYY-MM 格式");

    const options = await loadOptions(context);
    const categoryName = text(args, "category");
    const paymentMethodName = text(args, "paymentMethod");
    const category = categoryName ? resolveOption(options.categories, categoryName, "分類") : null;
    const paymentMethod = paymentMethodName ? resolveOption(options.paymentMethods, paymentMethodName, "付款方式") : null;

    const existingResult = await context.supabase
      .from("recurring_expenses")
      .select(RECURRING_SELECT)
      .eq("user_id", context.userId)
      .eq("name", name)
      .maybeSingle();
    if (existingResult.error) throw existingResult.error;
    const existing = existingResult.data as RecurringExpense | null;

    const changes: Record<string, unknown> = {};
    if (amount !== undefined) changes.amount = amount;
    if (typeof day === "number") changes.day_of_month = day;
    if (category) changes.category_id = category.id;
    if (paymentMethod) changes.payment_method_id = paymentMethod.id;
    if (mode) changes.amount_mode = mode;
    if (typeof args.enabled === "boolean") changes.enabled = args.enabled;

    if (existing) {
      if (newName) changes.name = newName;
      if (Object.keys(changes).length === 0) throw new AgentToolError("沒有要修改的欄位");
      const { data, error } = await context.supabase
        .from("recurring_expenses")
        .update({ ...changes, updated_at: new Date().toISOString() })
        .eq("user_id", context.userId)
        .eq("id", existing.id)
        .select(RECURRING_SELECT)
        .single();
      if (error) {
        if (error.code === "23505") throw new AgentToolError(`已經有另一條叫「${newName}」的固定費用`);
        throw error;
      }
      return {
        created: false,
        before: publicFixedExpense(existing, options),
        fixedExpense: publicFixedExpense(data as RecurringExpense, options),
      };
    }

    if (amount === undefined || typeof day !== "number" || !category || !paymentMethod) {
      throw new AgentToolError(`找不到叫「${name}」的固定費用。要新增的話必須填 amount、dayOfMonth、category、paymentMethod。`);
    }
    const { data, error } = await context.supabase
      .from("recurring_expenses")
      .insert({
        user_id: context.userId,
        name,
        ...changes,
        start_month: startMonth ?? toMonthId(context.today ?? getTodayInTaipei()),
      })
      .select(RECURRING_SELECT)
      .single();
    if (error) throw error;
    return { created: true, fixedExpense: publicFixedExpense(data as RecurringExpense, options) };
  },
};

export const AGENT_TOOLS: AgentTool[] = [
  listOptions,
  listTransactions,
  getMonthSummary,
  addTransaction,
  updateTransaction,
  setBudget,
  listFixedExpenses,
  saveFixedExpense,
];
