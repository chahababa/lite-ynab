import type { SupabaseClient } from "@supabase/supabase-js";

import { isValidMonthId } from "./cronAuth";
import {
  RECURRING_SELECT,
  getRecurringStatus,
  type RecurringExpense,
  type RecurringStatus,
} from "./recurringExpenses";
import { excludedCategoryIds, isExcludedGroup } from "./personalStats";
import { fetchRecurringMonthTransactions } from "./recurringExpensesServer";
import type { Category, CategoryGroup } from "./types";
import { getTodayInTaipei, monthDateRange, toMonthId } from "./utils";

/**
 * 給外部 AI agent 用的工具（透過 /api/mcp）。
 * - 每個查詢與寫入都用明確的 userId 篩選（service role 不受 RLS 保護，不能省）。
 * - agent 記的帳沿用既有的 source = 'hermes'，不需要改資料庫結構；
 *   修改也只限 agent 自己記的帳，不能動手記或刷卡匯入的交易。
 * - 固定費用（每月自動記帳的設定）可以查、新增、修改、暫停，不能刪除。
 * - 分類可以新增、搬到別的大項、改名；刪除只限從來沒用過的小項與空的大項
 *   （刪除分類會連帶刪掉它的交易，所以用過的一律拒絕）。
 * - 刻意沒有刪除交易的工具。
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

function bool(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new AgentToolError(`${key} 必須是 true 或 false`);
  return value;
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
  description: "列出可用的大項（groups）、分類（大項/小項）與付款方式。記帳、改預算或調整分類前先查，名稱要完全一致。",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  readOnly: true,
  async run(_args, context) {
    const [{ categories, paymentMethods }, groupsResult] = await Promise.all([
      loadOptions(context),
      context.supabase.from("category_groups").select("name").eq("user_id", context.userId).order("sort_order"),
    ]);
    if (groupsResult.error) throw groupsResult.error;
    return {
      groups: ((groupsResult.data ?? []) as { name: string }[]).map((g) => g.name),
      categories: categories.map((c) => c.label),
      paymentMethods: paymentMethods.map((p) => p.label),
    };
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
  description:
    "某個月各分類的預算、已花、剩餘，以及當月收入。預設是本月。totalBudget／totalSpent 只算個人的部分；標了 excludedFromStats 的分類（例如公司帳）另外加總在 excludedSpent。",
  inputSchema: {
    type: "object",
    properties: { month: { type: "string", description: "YYYY-MM；不填是本月" } },
    additionalProperties: false,
  },
  readOnly: true,
  async run(args, context) {
    const month = monthArg(args, context);
    const [{ categories }, budgetsResult, incomeResult, spent, groupsResult, categoryGroupsResult] = await Promise.all([
      loadOptions(context),
      context.supabase.from("budgets").select("category_id,allocated").eq("user_id", context.userId).eq("month_id", month),
      context.supabase.from("monthly_incomes").select("amount").eq("user_id", context.userId).eq("month_id", month).maybeSingle(),
      sumSpentByCategory(context, month),
      // 用 * 讀：exclude_from_stats 欄位還沒建立的資料庫也不會出錯，只是當作全部都要算。
      context.supabase.from("category_groups").select("*").eq("user_id", context.userId),
      context.supabase.from("categories").select("id,category_group_id").eq("user_id", context.userId),
    ]);
    if (budgetsResult.error) throw budgetsResult.error;
    if (incomeResult.error) throw incomeResult.error;
    if (groupsResult.error) throw groupsResult.error;
    if (categoryGroupsResult.error) throw categoryGroupsResult.error;
    const excluded = excludedCategoryIds(
      (groupsResult.data ?? []) as CategoryGroup[],
      (categoryGroupsResult.data ?? []) as Pick<Category, "id" | "category_group_id">[],
    );

    const allocated = new Map(
      ((budgetsResult.data ?? []) as { category_id: string; allocated: number }[]).map((row) => [row.category_id, row.allocated]),
    );
    const rows = categories
      .map((category) => {
        const budget = allocated.get(category.id) ?? 0;
        const used = spent.get(category.id) ?? 0;
        return {
          category: category.label,
          budget,
          spent: used,
          remaining: budget - used,
          /** true：所屬大項不算進個人統計（例如公司帳），沒有加進 totalBudget／totalSpent */
          excludedFromStats: excluded.has(category.id),
        };
      })
      .filter((row) => row.budget > 0 || row.spent > 0);
    const personalRows = rows.filter((row) => !row.excludedFromStats);

    return {
      month,
      income: (incomeResult.data as { amount: number } | null)?.amount ?? 0,
      totalBudget: personalRows.reduce((sum, row) => sum + row.budget, 0),
      totalSpent: personalRows.reduce((sum, row) => sum + row.spent, 0),
      /** 不算進個人統計的大項（例如公司帳）這個月花了多少；沒有加進 totalSpent */
      excludedSpent: rows.reduce((sum, row) => sum + (row.excludedFromStats ? row.spent : 0), 0),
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

type GroupRow = { id: string; name: string; sort_order: number };
type StructureCategory = { id: string; name: string; sort_order: number; category_group_id: string };

/** 大項與小項的完整結構（含底下沒有小項的大項）。 */
async function loadStructure({ supabase, userId }: AgentToolContext) {
  const [groupsResult, categoriesResult] = await Promise.all([
    supabase.from("category_groups").select("id,name,sort_order").eq("user_id", userId).order("sort_order"),
    supabase.from("categories").select("id,name,sort_order,category_group_id").eq("user_id", userId).order("sort_order"),
  ]);
  if (groupsResult.error) throw groupsResult.error;
  if (categoriesResult.error) throw categoriesResult.error;
  const groups = (groupsResult.data ?? []) as GroupRow[];
  const categories = (categoriesResult.data ?? []) as StructureCategory[];
  const groupName = new Map(groups.map((group) => [group.id, group.name]));
  const options: Option[] = categories.map((row) => {
    const name = groupName.get(row.category_group_id);
    return { id: row.id, name: row.name, label: name ? `${name}/${row.name}` : row.name };
  });
  return { groups, categories, options };
}
type Structure = Awaited<ReturnType<typeof loadStructure>>;

/** 大項、小項的新名稱：1～30 字，不能含「/」（「大項/小項」靠它分隔）。 */
function newNameArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = text(args, key);
  if (value === undefined) return undefined;
  if (value.length > 30) throw new AgentToolError(`${key} 太長（最多 30 字）`);
  if (/[/／>]/.test(value)) throw new AgentToolError(`${key} 不能包含「/」或「>」`);
  return value;
}

function findGroup(structure: Structure, requested: string) {
  const wanted = normalize(requested);
  return structure.groups.find((group) => normalize(group.name) === wanted) ?? null;
}

function requireGroup(structure: Structure, requested: string) {
  const group = findGroup(structure, requested);
  if (!group) {
    throw new AgentToolError(`找不到大項「${requested}」。現有的大項：${structure.groups.map((g) => g.name).join("、") || "（沒有）"}`);
  }
  return group;
}

const nextSortOrder = (rows: { sort_order: number }[]) => rows.reduce((max, row) => Math.max(max, Number(row.sort_order) || 0), 0) + 10;

function categoriesIn(structure: Structure, groupId: string) {
  return structure.categories.filter((category) => category.category_group_id === groupId);
}

/** 找到大項；找不到時只有 createGroup 為 true 才新增（避免打錯字就多出一個大項）。 */
async function resolveOrCreateGroup(
  context: AgentToolContext,
  structure: Structure,
  args: Record<string, unknown>,
  key: string,
  options: { excludeFromStats?: boolean } = {},
) {
  const requested = requiredText(args, key);
  const existing = findGroup(structure, requested);
  if (existing) return { group: existing, created: false };
  if (args.createGroup !== true) {
    throw new AgentToolError(
      `找不到大項「${requested}」。現有的大項：${structure.groups.map((g) => g.name).join("、") || "（沒有）"}。確定要新增這個大項的話，請帶 createGroup: true。`,
    );
  }
  const name = newNameArg(args, key) as string;
  const { data, error } = await context.supabase
    .from("category_groups")
    .insert({
      user_id: context.userId,
      name,
      sort_order: nextSortOrder(structure.groups),
      // 只有要排除時才帶這個欄位：預設就是 false，也讓還沒有這個欄位的資料庫照常能新增大項。
      ...(options.excludeFromStats ? { exclude_from_stats: true } : {}),
    })
    .select("id,name,sort_order")
    .single();
  if (error) {
    if (error.code === "23505") throw new AgentToolError(`已經有「${name}」這個大項了`);
    throw error;
  }
  return { group: data as GroupRow, created: true };
}

async function removeGroup(context: AgentToolContext, groupId: string) {
  const { error } = await context.supabase.from("category_groups").delete().eq("user_id", context.userId).eq("id", groupId);
  if (error) console.error("[mcp] failed to remove the group created for a failed request", { code: error.code });
}

const GROUP_ARG = { type: "string", description: "大項名稱，以 list_options 的 groups 為準" };
const EXCLUDED_NOTE =
  "標成「不算進個人統計」(excludedFromStats) 的大項，底下的帳照樣記、照樣查得到，但不算進 get_month_summary 的 totalBudget／totalSpent，花費另外加總在 excludedSpent；App 的預算合計、本月總覽與報表也不算它。";
const CREATE_GROUP_ARG = { type: "boolean", description: "大項不存在時是否新增。只有使用者明確要新增大項時才設 true" };

const addCategory: AgentTool = {
  name: "add_category",
  description:
    "在某個大項底下新增一個小項（分類）。要「新增大項」也用這個工具：帶 createGroup: true，並給它第一個小項的名稱（大項底下至少要有一個小項才會顯示在 App）。新的小項預算是 0，不影響任何已記的帳。新增大項時可以帶 excludeFromStats: true（例如公司帳、家人的附卡）：" +
    EXCLUDED_NOTE +
    "現有的大項要改這個設定，請用 set_group_exclude_from_stats。",
  inputSchema: {
    type: "object",
    properties: {
      group: GROUP_ARG,
      name: { type: "string", description: "新小項的名稱（最多 30 字，不能含「/」）" },
      createGroup: CREATE_GROUP_ARG,
      excludeFromStats: {
        type: "boolean",
        description: "只在 createGroup: true 新增大項時有用：新大項是否「不算進個人統計」。預設 false",
      },
    },
    required: ["group", "name"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const name = newNameArg(args, "name");
    if (!name) throw new AgentToolError("缺少 name");
    const structure = await loadStructure(context);
    const existingGroup = findGroup(structure, requiredText(args, "group"));
    if (existingGroup && categoriesIn(structure, existingGroup.id).some((c) => normalize(c.name) === normalize(name))) {
      throw new AgentToolError(`「${existingGroup.name}」底下已經有「${name}」了`);
    }
    const excludeFromStats = bool(args, "excludeFromStats") ?? false;
    if (excludeFromStats && (existingGroup || args.createGroup !== true)) {
      throw new AgentToolError(
        "excludeFromStats 只能在 createGroup: true 新增大項時使用。現有的大項請改用 set_group_exclude_from_stats。",
      );
    }
    const { group, created } = await resolveOrCreateGroup(context, structure, args, "group", { excludeFromStats });

    const { data, error } = await context.supabase
      .from("categories")
      .insert({
        user_id: context.userId,
        category_group_id: group.id,
        name,
        is_auto: false,
        auto_amount: 0,
        is_quick: false,
        sort_order: nextSortOrder(categoriesIn(structure, group.id)),
      })
      .select("id")
      .single();
    if (error || !data) {
      // 小項沒建成，就把剛剛為它新增的大項收回，不留下空的大項。
      if (created) await removeGroup(context, group.id);
      if (error?.code === "23505") throw new AgentToolError(`「${group.name}」底下已經有「${name}」了`);
      throw error ?? new Error("insert category returned no row");
    }

    // 跟 App 一樣順手建好本月的預算列（金額 0）；失敗不影響分類本身，預算頁打開時會自己補。
    const budget = await context.supabase.from("budgets").upsert(
      {
        user_id: context.userId,
        month_id: toMonthId(context.today ?? getTodayInTaipei()),
        category_id: (data as { id: string }).id,
        allocated: 0,
      },
      { onConflict: "user_id,month_id,category_id", ignoreDuplicates: true },
    );
    if (budget.error) console.error("[mcp] add_category could not create the budget row", { code: budget.error.code });

    return {
      created: true,
      groupCreated: created,
      category: `${group.name}/${name}`,
      ...(created ? { groupExcludedFromStats: excludeFromStats } : {}),
    };
  },
};

const updateCategory: AgentTool = {
  name: "update_category",
  description:
    "把一個小項（分類）搬到另一個大項，或改名。已經記的帳、預算、固定費用都會跟著這個小項走，不會遺失。搬到不存在的大項時要帶 createGroup: true。",
  inputSchema: {
    type: "object",
    properties: {
      category: { type: "string", description: "要改的小項，建議用「大項/小項」" },
      toGroup: { type: "string", description: "要搬去的大項名稱" },
      newName: { type: "string", description: "小項的新名稱（最多 30 字，不能含「/」）" },
      createGroup: CREATE_GROUP_ARG,
    },
    required: ["category"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const newName = newNameArg(args, "newName");
    const toGroupName = text(args, "toGroup");
    if (!newName && !toGroupName) throw new AgentToolError("請填 toGroup（搬到哪個大項）或 newName（新名稱）");

    const structure = await loadStructure(context);
    const target = resolveOption(structure.options, requiredText(args, "category"), "分類");
    const current = structure.categories.find((category) => category.id === target.id) as StructureCategory;
    const finalName = newName ?? current.name;

    const knownGroup = toGroupName ? findGroup(structure, toGroupName) : null;
    const finalGroupId = toGroupName ? knownGroup?.id : current.category_group_id;
    if (finalGroupId === current.category_group_id && finalName === current.name) {
      throw new AgentToolError(`「${target.label}」已經是這樣了，沒有需要修改的地方`);
    }
    if (
      finalGroupId &&
      categoriesIn(structure, finalGroupId).some((c) => c.id !== current.id && normalize(c.name) === normalize(finalName))
    ) {
      throw new AgentToolError(`目的地大項底下已經有「${finalName}」了，請同時用 newName 改一個名稱`);
    }

    const changes: Record<string, unknown> = {};
    if (finalName !== current.name) changes.name = finalName;
    let group: GroupRow | null = null;
    let groupCreated = false;
    if (toGroupName) {
      ({ group, created: groupCreated } = await resolveOrCreateGroup(context, structure, args, "toGroup"));
      if (group.id !== current.category_group_id) {
        changes.category_group_id = group.id;
        changes.sort_order = nextSortOrder(categoriesIn(structure, group.id));
      }
    }

    const { data, error } = await context.supabase
      .from("categories")
      .update(changes)
      .eq("user_id", context.userId)
      .eq("id", current.id)
      .select("id");
    if (error || (data ?? []).length === 0) {
      if (groupCreated && group) await removeGroup(context, group.id);
      if (error?.code === "23505") throw new AgentToolError(`目的地大項底下已經有「${finalName}」了，請同時用 newName 改一個名稱`);
      throw error ?? new AgentToolError("找不到這個小項，可能剛被刪除。請用 list_options 重新查。");
    }

    const groupLabel = group?.name ?? structure.groups.find((g) => g.id === current.category_group_id)?.name ?? "";
    return { updated: true, groupCreated, before: target.label, category: `${groupLabel}/${finalName}` };
  },
};

const renameGroup: AgentTool = {
  name: "rename_group",
  description: "把一個大項改名。底下的小項、已經記的帳和預算都不變。",
  inputSchema: {
    type: "object",
    properties: { group: GROUP_ARG, newName: { type: "string", description: "大項的新名稱（最多 30 字，不能含「/」）" } },
    required: ["group", "newName"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const newName = newNameArg(args, "newName");
    if (!newName) throw new AgentToolError("缺少 newName");
    const structure = await loadStructure(context);
    const group = requireGroup(structure, requiredText(args, "group"));
    if (group.name === newName) throw new AgentToolError(`大項已經叫「${newName}」了`);
    if (structure.groups.some((g) => g.id !== group.id && normalize(g.name) === normalize(newName))) {
      throw new AgentToolError(`已經有另一個大項叫「${newName}」了。要合併的話，請用 update_category 把小項一個一個搬過去。`);
    }
    const { data, error } = await context.supabase
      .from("category_groups")
      .update({ name: newName })
      .eq("user_id", context.userId)
      .eq("id", group.id)
      .select("id");
    if (error) {
      if (error.code === "23505") throw new AgentToolError(`已經有另一個大項叫「${newName}」了`);
      throw error;
    }
    if ((data ?? []).length === 0) throw new AgentToolError("找不到這個大項，可能剛被刪除。請用 list_options 重新查。");
    return { updated: true, before: group.name, group: newName, categories: categoriesIn(structure, group.id).length };
  },
};

const setGroupExcludeFromStats: AgentTool = {
  name: "set_group_exclude_from_stats",
  description:
    "設定一個現有的大項要不要「不算進個人統計」。" + EXCLUDED_NOTE + "只改這個開關，不會動任何交易、預算或小項。回傳修改前後的值。",
  inputSchema: {
    type: "object",
    properties: {
      group: GROUP_ARG,
      excludeFromStats: { type: "boolean", description: "true＝不算進個人統計；false＝算進個人統計" },
    },
    required: ["group", "excludeFromStats"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const excludeFromStats = bool(args, "excludeFromStats");
    if (excludeFromStats === undefined) throw new AgentToolError("缺少 excludeFromStats");
    const structure = await loadStructure(context);
    const group = requireGroup(structure, requiredText(args, "group"));

    const current = await context.supabase
      .from("category_groups")
      .select("*")
      .eq("user_id", context.userId)
      .eq("id", group.id)
      .limit(1);
    if (current.error) throw current.error;
    const row = ((current.data ?? []) as CategoryGroup[])[0];
    if (!row) throw new AgentToolError("找不到這個大項，可能剛被刪除。請用 list_options 重新查。");
    const before = isExcludedGroup(row);
    const result = { group: group.name, before, after: excludeFromStats, categories: categoriesIn(structure, group.id).length };
    if (before === excludeFromStats) return { updated: false, ...result };

    const { data, error } = await context.supabase
      .from("category_groups")
      .update({ exclude_from_stats: excludeFromStats })
      .eq("user_id", context.userId)
      .eq("id", group.id)
      .select("id");
    if (error) throw error;
    if ((data ?? []).length === 0) throw new AgentToolError("找不到這個大項，可能剛被刪除。請用 list_options 重新查。");
    return { updated: true, ...result };
  },
};

/** 這個小項有沒有被用到：任何一筆交易、固定費用或刷卡自動歸類規則。有的話不能刪。 */
async function categoryUsage(context: AgentToolContext, categoryId: string) {
  const check = (table: string) =>
    context.supabase.from(table).select("id").eq("user_id", context.userId).eq("category_id", categoryId).limit(1);
  const [transactions, fixedExpenses, autoRules] = await Promise.all([
    check("transactions"),
    check("recurring_expenses"),
    check("ctbc_auto_rules"),
  ]);
  for (const result of [transactions, fixedExpenses, autoRules]) if (result.error) throw result.error;
  const reasons: string[] = [];
  if ((transactions.data ?? []).length > 0) reasons.push("已經有交易紀錄");
  if ((fixedExpenses.data ?? []).length > 0) reasons.push("有固定費用設定在用它");
  if ((autoRules.data ?? []).length > 0) reasons.push("有刷卡自動歸類規則在用它");
  return reasons;
}

const deleteCategory: AgentTool = {
  name: "delete_category",
  description:
    "刪除一個「從來沒用過」的小項（沒有任何交易、固定費用、自動歸類規則）。只要用過就會拒絕，因為刪除分類會連同它的交易一起消失；那種情況請改用 update_category 搬到別的大項，或請使用者自己在 App 裡處理。App 會自動把半年沒用的小項收進「很少用」，通常不需要刪。",
  inputSchema: {
    type: "object",
    properties: { category: { type: "string", description: "要刪的小項，請用「大項/小項」" } },
    required: ["category"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const structure = await loadStructure(context);
    const target = resolveOption(structure.options, requiredText(args, "category"), "分類");
    const reasons = await categoryUsage(context, target.id);
    if (reasons.length > 0) {
      throw new AgentToolError(`不能刪除「${target.label}」：${reasons.join("、")}。刪除會讓這些資料一起消失，所以這個工具不做；請使用者自己在 App 裡處理。`);
    }
    const { data, error } = await context.supabase
      .from("categories")
      .delete()
      .eq("user_id", context.userId)
      .eq("id", target.id)
      .select("id");
    if (error) throw error;
    if ((data ?? []).length === 0) throw new AgentToolError("找不到這個小項，可能已經被刪除。");
    return { deleted: true, category: target.label };
  },
};

const deleteGroup: AgentTool = {
  name: "delete_group",
  description: "刪除一個「底下已經沒有任何小項」的大項。還有小項時會拒絕；請先把小項搬走（update_category）或刪掉沒用過的（delete_category）。",
  inputSchema: {
    type: "object",
    properties: { group: GROUP_ARG },
    required: ["group"],
    additionalProperties: false,
  },
  readOnly: false,
  async run(args, context) {
    const structure = await loadStructure(context);
    const group = requireGroup(structure, requiredText(args, "group"));
    const inside = categoriesIn(structure, group.id);
    if (inside.length > 0) {
      throw new AgentToolError(`不能刪除大項「${group.name}」：底下還有 ${inside.length} 個小項（${inside.map((c) => c.name).join("、")}）。`);
    }
    // 讀完到刪除之間如果剛好有小項搬進來，刪除會把它一起帶走；刪之前再確認一次是空的。
    const recheck = await context.supabase
      .from("categories")
      .select("id")
      .eq("user_id", context.userId)
      .eq("category_group_id", group.id)
      .limit(1);
    if (recheck.error) throw recheck.error;
    if ((recheck.data ?? []).length > 0) throw new AgentToolError(`不能刪除大項「${group.name}」：底下還有小項。`);
    const { error } = await context.supabase.from("category_groups").delete().eq("user_id", context.userId).eq("id", group.id);
    if (error) throw error;
    return { deleted: true, group: group.name };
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
  addCategory,
  updateCategory,
  renameGroup,
  setGroupExcludeFromStats,
  deleteCategory,
  deleteGroup,
];
