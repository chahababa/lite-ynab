// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecurringExpensesClient } from "./RecurringExpensesClient";

const db = vi.hoisted(() => ({
  calls: [] as { table: string; op: string; payload?: unknown }[],
  rules: [] as Record<string, unknown>[],
  transactions: [] as Record<string, unknown>[],
  failWrites: false,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
    createElement("a", { href, ...props }, children),
}));

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils")>()),
  getTodayInTaipei: () => "2026-12-08",
}));

vi.mock("@/lib/supabaseClient", () => ({
  getSupabaseBrowserClient: () => ({
    from: (table: string) => {
      const query = (op: string, payload?: unknown) => {
        if (op !== "select") db.calls.push({ table, op, payload });
        const chain: Record<string, unknown> = {};
        for (const method of ["select", "eq", "order", "gte", "lt", "limit"]) chain[method] = () => chain;
        chain.then = (resolve: (value: unknown) => unknown) => {
          const tables: Record<string, unknown> = {
            recurring_expenses: db.rules,
            category_groups: [{ id: "g1", name: "固定的帳單花費", sort_order: 10 }],
            categories: [
              { id: "cat-rent", name: "房租🏠", sort_order: 10, category_group_id: "g1" },
              { id: "cat-gas", name: "瓦斯費", sort_order: 20, category_group_id: "g1" },
            ],
            payment_methods: [{ id: "pay-esun", name: "玉山個人帳戶", sort_order: 10 }],
            transactions: db.transactions,
          };
          return Promise.resolve({
            data: op === "select" ? tables[table] : null,
            error: op !== "select" && db.failWrites ? { message: "boom" } : null,
          }).then(resolve);
        };
        return chain;
      };
      return {
        select: () => query("select"),
        insert: (payload: unknown) => query("insert", payload),
        update: (payload: unknown) => query("update", payload),
        delete: () => query("delete"),
      };
    },
  }),
}));

const RENT = {
  id: "r-rent",
  name: "房租",
  amount: 35000,
  day_of_month: 10,
  category_id: "cat-rent",
  payment_method_id: "pay-esun",
  amount_mode: "fixed",
  enabled: true,
  start_month: "2026-12",
};
const GAS = { ...RENT, id: "r-gas", name: "瓦斯費", amount: 800, day_of_month: 5, category_id: "cat-gas", amount_mode: "variable" };

describe("RecurringExpensesClient", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    db.calls = [];
    db.failWrites = false;
    db.rules = [GAS, RENT];
    db.transactions = [];
  });

  it("lists fixed expenses with their settings and this month's status", async () => {
    render(createElement(RecurringExpensesClient));

    const rent = await screen.findByLabelText("固定費用 房租");
    expect(rent).toHaveTextContent("$35,000");
    expect(rent).toHaveTextContent("每月 10 號・固定的帳單花費・房租🏠・玉山個人帳戶・金額固定");
    expect(rent).toHaveTextContent("本月 12/10 自動記");
    expect(screen.getByLabelText("固定費用 瓦斯費")).toHaveTextContent("已到期，請確認本月金額");
    // 還沒到期的不能提早記
    expect(screen.queryByLabelText("房租 本月金額")).toBeNull();
  });

  it("shows a rule as done once this month's entry exists", async () => {
    db.transactions = [{ category_id: "cat-gas", amount: 912, source: "recurring", source_id: "r-gas:2026-12" }];
    render(createElement(RecurringExpensesClient));
    expect(await screen.findByLabelText("固定費用 瓦斯費")).toHaveTextContent("本月已記");
    expect(screen.queryByLabelText("瓦斯費 本月金額")).toBeNull();
  });

  it("records a variable expense with the amount the user confirms", async () => {
    render(createElement(RecurringExpensesClient));
    const amount = await screen.findByLabelText("瓦斯費 本月金額");
    expect(amount).toHaveValue("800");
    expect(amount.className).toContain("text-center");

    fireEvent.change(amount, { target: { value: "912" } });
    fireEvent.click(screen.getByRole("button", { name: "現在記這個月" }));

    expect(await screen.findByText("已記一筆「瓦斯費」$912。")).toBeInTheDocument();
    expect(db.calls).toEqual([
      {
        table: "transactions",
        op: "insert",
        payload: {
          date: "2026-12-05",
          amount: 912,
          category_id: "cat-gas",
          payment_method_id: "pay-esun",
          note: "瓦斯費",
          source: "recurring",
          source_id: "r-gas:2026-12",
          source_text: "[recurring] 2026-12-05 瓦斯費 912",
          metadata: { recurring: { ruleId: "r-gas", month: "2026-12", amountMode: "variable" } },
        },
      },
    ]);
  });

  it("adds a fixed expense", async () => {
    render(createElement(RecurringExpensesClient));
    await screen.findByLabelText("固定費用 房租");

    fireEvent.change(screen.getByLabelText("名稱"), { target: { value: " 定期存款 " } });
    fireEvent.change(screen.getByLabelText("每月金額"), { target: { value: "100,000" } });
    fireEvent.change(screen.getByLabelText("每月幾號"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("記到分類"), { target: { value: "cat-rent" } });
    fireEvent.change(screen.getByLabelText("付款方式"), { target: { value: "pay-esun" } });
    fireEvent.change(screen.getByLabelText("從哪個月開始"), { target: { value: "2027-01" } });
    fireEvent.click(screen.getByRole("button", { name: "新增固定費用" }));

    expect(await screen.findByText("已新增「定期存款」。")).toBeInTheDocument();
    expect(db.calls).toEqual([
      {
        table: "recurring_expenses",
        op: "insert",
        payload: {
          name: "定期存款",
          amount: 100000,
          day_of_month: 5,
          category_id: "cat-rent",
          payment_method_id: "pay-esun",
          amount_mode: "fixed",
          start_month: "2027-01",
        },
      },
    ]);
  });

  it("refuses an incomplete form without writing anything", async () => {
    render(createElement(RecurringExpensesClient));
    await screen.findByLabelText("固定費用 房租");

    fireEvent.click(screen.getByRole("button", { name: "新增固定費用" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("請填名稱");

    fireEvent.change(screen.getByLabelText("名稱"), { target: { value: "車貸" } });
    fireEvent.change(screen.getByLabelText("每月金額"), { target: { value: "12000" } });
    fireEvent.change(screen.getByLabelText("每月幾號"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "新增固定費用" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1 到 31");

    expect(db.calls).toHaveLength(0);
  });

  it("edits the amount of an existing rule", async () => {
    render(createElement(RecurringExpensesClient));
    await screen.findByLabelText("固定費用 房租");

    fireEvent.click(screen.getByRole("button", { name: "編輯 房租" }));
    expect(screen.getByLabelText("每月金額")).toHaveValue("35000");
    expect(screen.queryByLabelText("從哪個月開始")).toBeNull();
    fireEvent.change(screen.getByLabelText("每月金額"), { target: { value: "36000" } });
    fireEvent.click(screen.getByRole("button", { name: "儲存修改" }));

    expect(await screen.findByText(/已更新「房租」/)).toBeInTheDocument();
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]).toMatchObject({
      table: "recurring_expenses",
      op: "update",
      payload: { name: "房租", amount: 36000, day_of_month: 10, amount_mode: "fixed" },
    });
    expect(screen.getByRole("button", { name: "新增固定費用" })).toBeInTheDocument();
  });

  it("pauses a rule, asks before deleting, and reports a failed write", async () => {
    render(createElement(RecurringExpensesClient));
    await screen.findByLabelText("固定費用 房租");

    fireEvent.click(screen.getByRole("button", { name: "暫停 房租" }));
    expect(await screen.findByText("已暫停「房租」，之後不會自動記。")).toBeInTheDocument();
    expect(db.calls.at(-1)).toMatchObject({ table: "recurring_expenses", op: "update", payload: { enabled: false } });

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "刪除 房租" }));
    expect(confirm).toHaveBeenCalled();
    expect(db.calls).toHaveLength(1);

    confirm.mockReturnValue(true);
    db.failWrites = true;
    fireEvent.click(screen.getByRole("button", { name: "刪除 房租" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("沒有成功");
    expect(db.calls.at(-1)).toMatchObject({ table: "recurring_expenses", op: "delete" });
  });
});
