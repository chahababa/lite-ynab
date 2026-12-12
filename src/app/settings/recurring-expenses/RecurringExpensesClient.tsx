"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button as M3Button } from "@/components/m3/Button";
import { getShortCategoryName } from "@/lib/categoryDisplay";
import {
  RECURRING_SELECT,
  buildRecurringTransaction,
  getRecurringStatus,
  type RecurringAmountMode,
  type RecurringExpense,
  type RecurringMonthTransaction,
  type RecurringStatus,
} from "@/lib/recurringExpenses";
import { getSupabaseBrowserClient } from "@/lib/supabaseClient";
import { getTodayInTaipei, monthDateRange } from "@/lib/utils";

type Choice = { id: string; label: string };
type FormState = {
  name: string;
  amount: string;
  day: string;
  categoryId: string;
  paymentMethodId: string;
  mode: RecurringAmountMode;
  startMonth: string;
};

const inputClass =
  "h-10 w-full rounded-xs border border-outline-variant bg-surface px-3 text-body-md text-on-surface outline-none focus:border-2 focus:border-primary";
const numberClass = `${inputClass} text-center font-mono tabular-nums`;
const smallButtonClass =
  "h-9 shrink-0 rounded-badge px-3 text-label-md transition-colors duration-m3-short disabled:opacity-40";

const money = (amount: number) => `$${amount.toLocaleString("en-US")}`;
const digits = (value: string) => value.replace(/[^\d]/g, "");

function shiftMonth(monthId: string, offset: number) {
  const [year, month] = monthId.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function statusText(status: RecurringStatus, dueDate: string) {
  const day = `${Number(dueDate.slice(5, 7))}/${Number(dueDate.slice(8, 10))}`;
  switch (status) {
    case "posted":
      return "本月已記";
    case "paused":
      return "已暫停";
    case "not_started":
      return "下個月開始";
    case "upcoming":
      return `本月 ${day} 自動記`;
    case "recorded_elsewhere":
      return "本月已經記過同一筆，不會重複記";
    case "due":
      return "已到期，明天早上會自動記";
    case "needs_amount":
      return "已到期，請確認本月金額";
  }
}

export function RecurringExpensesClient() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const today = useMemo(() => getTodayInTaipei(), []);
  const monthId = today.slice(0, 7);
  const emptyForm = useCallback(
    (): FormState => ({ name: "", amount: "", day: "", categoryId: "", paymentMethodId: "", mode: "fixed", startMonth: monthId }),
    [monthId],
  );

  const [rules, setRules] = useState<RecurringExpense[] | null>(null);
  const [monthTransactions, setMonthTransactions] = useState<RecurringMonthTransaction[]>([]);
  const [categories, setCategories] = useState<Choice[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<Choice[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  /** 每條到期費用「本月金額」輸入框的內容；沒改過就用設定的金額。 */
  const [confirmAmounts, setConfirmAmounts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const { start, end } = monthDateRange(monthId);
    const [rulesResult, groupsResult, categoriesResult, paymentsResult, transactionsResult] = await Promise.all([
      supabase.from("recurring_expenses").select(RECURRING_SELECT).order("day_of_month", { ascending: true }),
      supabase.from("category_groups").select("id,name,sort_order").order("sort_order", { ascending: true }),
      supabase.from("categories").select("id,name,sort_order,category_group_id").order("sort_order", { ascending: true }),
      supabase.from("payment_methods").select("id,name,sort_order").order("sort_order", { ascending: true }),
      supabase.from("transactions").select("category_id,amount,source,source_id").gte("date", start).lt("date", end).limit(1000),
    ]);
    if (rulesResult.error || groupsResult.error || categoriesResult.error || paymentsResult.error || transactionsResult.error) {
      throw new Error("讀取固定費用失敗，請稍後再試");
    }

    const groups = (groupsResult.data ?? []) as { id: string; name: string }[];
    const groupOrder = new Map(groups.map((group, index) => [group.id, index]));
    const groupName = new Map(groups.map((group) => [group.id, group.name]));
    setCategories(
      ((categoriesResult.data ?? []) as { id: string; name: string; sort_order: number; category_group_id: string }[])
        .slice()
        .sort(
          (a, b) =>
            (groupOrder.get(a.category_group_id) ?? 0) - (groupOrder.get(b.category_group_id) ?? 0) || a.sort_order - b.sort_order,
        )
        .map((category) => {
          const group = groupName.get(category.category_group_id) ?? "";
          return { id: category.id, label: `${group}・${getShortCategoryName(category.name, group)}` };
        }),
    );
    setPaymentMethods(((paymentsResult.data ?? []) as { id: string; name: string }[]).map((p) => ({ id: p.id, label: p.name })));
    setMonthTransactions((transactionsResult.data ?? []) as RecurringMonthTransaction[]);
    setRules((rulesResult.data ?? []) as RecurringExpense[]);
  }, [monthId, supabase]);

  useEffect(() => {
    load().catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "讀取失敗"));
  }, [load]);

  const labelOf = (choices: Choice[], id: string, missing: string) => choices.find((item) => item.id === id)?.label ?? missing;

  async function run(action: () => PromiseLike<{ error: unknown }>, done: string, failed: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: actionError } = await action();
      if (actionError) throw actionError;
      await load();
      setMessage(done);
      return true;
    } catch {
      setError(failed);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startEdit(rule: RecurringExpense) {
    setEditingId(rule.id);
    setError("");
    setMessage("");
    setForm({
      name: rule.name,
      amount: String(rule.amount),
      day: String(rule.day_of_month),
      categoryId: rule.category_id,
      paymentMethodId: rule.payment_method_id,
      mode: rule.amount_mode,
      startMonth: rule.start_month,
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm());
  }

  async function save() {
    const name = form.name.trim();
    const amount = Number(form.amount);
    const day = Number(form.day);
    if (!name) return setError("請填名稱，例如「房租」。");
    if (!Number.isInteger(amount) || amount <= 0) return setError("金額請填大於 0 的整數。");
    if (!Number.isInteger(day) || day < 1 || day > 31) return setError("每月幾號請填 1 到 31。");
    if (!form.categoryId) return setError("請選擇分類。");
    if (!form.paymentMethodId) return setError("請選擇付款方式。");

    const fields = {
      name,
      amount,
      day_of_month: day,
      category_id: form.categoryId,
      payment_method_id: form.paymentMethodId,
      amount_mode: form.mode,
    };
    const ok = await run(
      async () =>
        editingId
          ? supabase.from("recurring_expenses").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", editingId)
          : supabase.from("recurring_expenses").insert({ ...fields, start_month: form.startMonth }),
      editingId ? `已更新「${name}」。新的設定從還沒記的月份開始適用。` : `已新增「${name}」。`,
      "沒有成功，請稍後再試。同一個名稱只能設一條固定費用。",
    );
    if (ok) cancelEdit();
  }

  async function postNow(rule: RecurringExpense) {
    const amount = Number(confirmAmounts[rule.id] ?? rule.amount);
    if (!Number.isInteger(amount) || amount <= 0) return setError("本月金額請填大於 0 的整數。");
    await run(
      async () => supabase.from("transactions").insert(buildRecurringTransaction(rule, monthId, amount)),
      `已記一筆「${rule.name}」${money(amount)}。`,
      "沒有記成功，可能這個月已經記過了，請重新整理後再看。",
    );
  }

  return (
    <main aria-busy={busy} className="min-h-screen bg-background font-sans text-on-surface">
      <div className="mx-auto max-w-md space-y-4 px-4 py-4 pb-24">
        <Link className="text-body-sm text-primary hover:underline" href="/settings">
          ← 回設定
        </Link>
        <div>
          <h1 className="text-headline-sm">固定費用</h1>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            每月固定要付、又沒有刷卡通知的費用（例如房租、轉帳的定期存款）。到了設定的日子，系統會在早上自動記一筆並發 Telegram
            通知；同一條費用一個月只會記一次。金額會變的不會直接記，到期時提醒你回來填實際金額。
          </p>
        </div>

        {error ? (
          <p role="alert" className="rounded-md bg-money-warn-container px-4 py-2 text-body-sm text-money-warn">
            {error}
          </p>
        ) : null}
        {message ? (
          <p role="status" className="rounded-md bg-primary-container px-4 py-2 text-body-sm text-primary-on-container">
            {message}
          </p>
        ) : null}

        <section className="rounded-tile shadow-card border border-outline bg-surface p-4">
          <h2 className="text-title-md">目前的固定費用</h2>
          {rules === null ? (
            <p className="mt-2 text-body-sm text-on-surface-variant">載入中...</p>
          ) : rules.length === 0 ? (
            <p className="mt-2 text-body-sm text-on-surface-variant">還沒有固定費用。在下面新增第一條。</p>
          ) : (
            <ul className="mt-2 divide-y divide-outline-variant">
              {rules.map((rule) => {
                const { status, dueDate } = getRecurringStatus(rule, monthTransactions, today);
                const canPost = status === "due" || status === "needs_amount";
                return (
                  <li key={rule.id} className="space-y-2 py-3" aria-label={`固定費用 ${rule.name}`}>
                    <div className={rule.enabled ? "" : "opacity-50"}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 break-words text-body-md font-medium text-on-surface">{rule.name}</p>
                        <p className="shrink-0 font-mono text-body-md tabular-nums text-on-surface">{money(rule.amount)}</p>
                      </div>
                      <p className="text-body-sm text-on-surface-variant">
                        每月 {rule.day_of_month} 號・{labelOf(categories, rule.category_id, "（分類已刪除）")}・
                        {labelOf(paymentMethods, rule.payment_method_id, "（付款方式已刪除）")}・
                        {rule.amount_mode === "fixed" ? "金額固定" : "金額會變"}
                      </p>
                      <p className={`text-body-sm ${canPost ? "text-money-warn" : "text-primary"}`}>{statusText(status, dueDate)}</p>
                    </div>

                    {canPost ? (
                      <div className="flex items-center gap-2">
                        <input
                          aria-label={`${rule.name} 本月金額`}
                          inputMode="numeric"
                          value={confirmAmounts[rule.id] ?? String(rule.amount)}
                          onChange={(event) => setConfirmAmounts((prev) => ({ ...prev, [rule.id]: digits(event.target.value) }))}
                          className={numberClass}
                        />
                        <M3Button variant="tonal" className="shrink-0" disabled={busy} onClick={() => void postNow(rule)}>
                          現在記這個月
                        </M3Button>
                      </div>
                    ) : null}

                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`編輯 ${rule.name}`}
                        onClick={() => startEdit(rule)}
                        className={`${smallButtonClass} border border-outline-variant text-primary hover:bg-primary/5 active:bg-primary/10`}
                      >
                        編輯
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`${rule.enabled ? "暫停" : "啟用"} ${rule.name}`}
                        onClick={() =>
                          void run(
                            async () =>
                              supabase
                                .from("recurring_expenses")
                                .update({ enabled: !rule.enabled, updated_at: new Date().toISOString() })
                                .eq("id", rule.id),
                            rule.enabled ? `已暫停「${rule.name}」，之後不會自動記。` : `已啟用「${rule.name}」。`,
                            "沒有成功，請稍後再試。",
                          )
                        }
                        className={`${smallButtonClass} border border-outline-variant text-primary hover:bg-primary/5 active:bg-primary/10`}
                      >
                        {rule.enabled ? "暫停" : "啟用"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`刪除 ${rule.name}`}
                        onClick={() => {
                          if (!window.confirm(`確定刪除固定費用「${rule.name}」？已經記的帳不會被刪。`)) return;
                          if (editingId === rule.id) cancelEdit();
                          void run(
                            async () => supabase.from("recurring_expenses").delete().eq("id", rule.id),
                            `已刪除「${rule.name}」。已經記的帳還在。`,
                            "沒有成功，請稍後再試。",
                          );
                        }}
                        className={`${smallButtonClass} text-money-expense hover:bg-money-expense/5 active:bg-money-expense/10`}
                      >
                        刪除
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="space-y-3 rounded-tile shadow-card border border-outline bg-surface p-4">
          <h2 className="text-title-md">{editingId ? `編輯「${form.name}」` : "新增固定費用"}</h2>
          <label className="block space-y-1">
            <span className="text-label-md text-on-surface-variant">名稱</span>
            <input
              aria-label="名稱"
              value={form.name}
              maxLength={60}
              onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="例如：房租"
              className={inputClass}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-label-md text-on-surface-variant">每月金額</span>
              <input
                aria-label="每月金額"
                inputMode="numeric"
                value={form.amount}
                onChange={(event) => setForm((prev) => ({ ...prev, amount: digits(event.target.value) }))}
                className={numberClass}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-label-md text-on-surface-variant">每月幾號</span>
              <input
                aria-label="每月幾號"
                inputMode="numeric"
                value={form.day}
                onChange={(event) => setForm((prev) => ({ ...prev, day: digits(event.target.value).slice(0, 2) }))}
                placeholder="1–31"
                className={numberClass}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-label-md text-on-surface-variant">記到分類</span>
            <select
              aria-label="記到分類"
              value={form.categoryId}
              onChange={(event) => setForm((prev) => ({ ...prev, categoryId: event.target.value }))}
              className={inputClass}
            >
              <option value="">請選擇</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-label-md text-on-surface-variant">付款方式</span>
            <select
              aria-label="付款方式"
              value={form.paymentMethodId}
              onChange={(event) => setForm((prev) => ({ ...prev, paymentMethodId: event.target.value }))}
              className={inputClass}
            >
              <option value="">請選擇</option>
              {paymentMethods.map((method) => (
                <option key={method.id} value={method.id}>
                  {method.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-label-md text-on-surface-variant">金額</span>
            <select
              aria-label="金額固定或會變"
              value={form.mode}
              onChange={(event) => setForm((prev) => ({ ...prev, mode: event.target.value as RecurringAmountMode }))}
              className={inputClass}
            >
              <option value="fixed">每月一樣，到期直接記</option>
              <option value="variable">每月不一樣，到期提醒我填金額</option>
            </select>
          </label>
          {editingId ? null : (
            <label className="block space-y-1">
              <span className="text-label-md text-on-surface-variant">從哪個月開始</span>
              <select
                aria-label="從哪個月開始"
                value={form.startMonth}
                onChange={(event) => setForm((prev) => ({ ...prev, startMonth: event.target.value }))}
                className={inputClass}
              >
                <option value={monthId}>這個月（{monthId}）</option>
                <option value={shiftMonth(monthId, 1)}>下個月（{shiftMonth(monthId, 1)}）</option>
              </select>
            </label>
          )}
          <M3Button variant="filled" className="h-11 w-full" disabled={busy} onClick={() => void save()}>
            {editingId ? "儲存修改" : "新增固定費用"}
          </M3Button>
          {editingId ? (
            <M3Button variant="text" className="w-full" disabled={busy} onClick={cancelEdit}>
              取消編輯
            </M3Button>
          ) : null}
        </section>
      </div>
    </main>
  );
}
