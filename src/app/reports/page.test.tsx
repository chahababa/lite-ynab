// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ReportsPage from "@/app/reports/page";
import type { ReportData } from "@/lib/types";

const { fetchReportsData, routerValue } = vi.hoisted(() => ({
  fetchReportsData: vi.fn(),
  routerValue: {
    replace: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerValue,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) =>
    createElement("a", { href, ...props }, children),
}));

vi.mock("@/lib/data", () => ({
  fetchReportsData,
}));

vi.mock("@/lib/supabaseClient", () => ({
  getSupabaseBrowserClient: () => ({
    auth: {
      onAuthStateChange: () => ({
        data: {
          subscription: {
            unsubscribe: vi.fn(),
          },
        },
      }),
    },
  }),
}));

describe("ReportsPage", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    fetchReportsData.mockResolvedValue({
      user: { email: "demo@example.com" },
      period: {
        mode: "month",
        startMonthId: "\t=1+1",
        endMonthId: "2026-04",
        monthCount: 1,
        previousStartMonthId: "2026-03",
        previousEndMonthId: "2026-03",
      },
      summary: {
        income: 50000,
        allocated: 30000,
        spent: 18200,
        unallocated: 20000,
        remainingAfterSpending: 31800,
        transactionCount: 6,
        overspentCount: 1,
        previousSpent: 16000,
        deltaSpent: 2200,
      },
      categoryGroups: [
        {
          id: "group-personal",
          name: "個人",
          allocated: 10000,
          spent: 6200,
          remaining: 3800,
          transactionCount: 3,
          previousSpent: 5000,
          deltaSpent: 1200,
        },
      ],
      groupDetails: [
        {
          group: {
            id: "group-personal",
            name: "個人",
            allocated: 10000,
            spent: 6200,
            remaining: 3800,
            transactionCount: 3,
            previousSpent: 5000,
            deltaSpent: 1200,
          },
          categories: [
            {
              id: "cat-food",
              name: "飲食",
              allocated: 6000,
              spent: 4200,
              remaining: 1800,
              transactionCount: 2,
              previousSpent: 3000,
              deltaSpent: 1200,
            },
          ],
        },
      ],
      categories: [
        {
          id: "cat-food",
          name: "\t=1+1",
          allocated: 6000,
          spent: 4200,
          remaining: 1800,
          transactionCount: 2,
          previousSpent: 3000,
          deltaSpent: 1200,
        },
      ],
      paymentMethods: [
        {
          id: "pm-cash",
          name: "現金",
          spent: 4200,
          transactionCount: 2,
          previousSpent: 3600,
          deltaSpent: 600,
          share: 0.23,
        },
      ],
      trend: [
        {
          monthId: "2026-04",
          label: "2026年 4月",
          income: 50000,
          allocated: 30000,
          spent: 18200,
          unallocated: 20000,
        },
      ],
      recentTransactions: [
        {
          id: "tx-1",
          user_id: "user-1",
          date: "2026-04-01",
          amount: 120,
          category_id: "cat-food",
          payment_method_id: "pm-cash",
          note: "早餐",
          categoryGroupName: "個人",
          categoryName: "飲食",
          paymentMethodName: "現金",
        },
      ],
    });

    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:test"),
      revokeObjectURL: vi.fn(),
    });
  });

  it("renders report page and supports export actions", async () => {
    render(createElement(ReportsPage));

    expect(await screen.findByText("報表分析")).toBeInTheDocument();
    const csvButton = screen.getByRole("button", { name: /CSV/i });
    const excelButton = screen.getByRole("button", { name: /Excel/i });
    expect(csvButton).toHaveClass("h-11", "min-w-11", "text-on-surface");
    expect(excelButton).toHaveClass("h-11", "min-w-11", "text-on-surface");

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    fireEvent.click(csvButton);
    fireEvent.click(excelButton);

    await waitFor(() => {
      expect(clickSpy).toHaveBeenCalledTimes(2);
    });

    clickSpy.mockRestore();
  });

  it("neutralizes formula-capable report text in CSV and HTML-XLS exports", async () => {
    const blobParts: BlobPart[][] = [];
    vi.stubGlobal(
      "Blob",
      class {
        constructor(parts: BlobPart[]) {
          blobParts.push(parts);
        }
      },
    );
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(createElement(ReportsPage));

    await screen.findByText("報表分析");
    fireEvent.click(screen.getByRole("button", { name: /CSV/i }));
    fireEvent.click(screen.getByRole("button", { name: /Excel/i }));

    expect(String(blobParts[0][0])).toContain("'\t=1+1");
    expect(String(blobParts[1][0])).toContain("&#39;\t=1+1");
    clickSpy.mockRestore();
  });

  it("discards a stale month response and hides exports while changing month", async () => {
    const fixture = await fetchReportsData();
    let finishOld!: (data: ReportData) => void;
    let finishNew!: (data: ReportData) => void;
    fetchReportsData.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    fetchReportsData.mockImplementationOnce(() => new Promise((resolve) => { finishNew = resolve; }));
    render(createElement(ReportsPage));
    fireEvent.click(screen.getByRole("button", { name: "上一個月" }));
    expect(screen.queryByRole("button", { name: /CSV/i })).not.toBeInTheDocument();
    await act(async () => finishNew({ ...fixture, summary: { ...fixture.summary, spent: 123, previousSpent: 0, deltaSpent: 123 } }));
    expect(screen.getAllByText(/增加.*123.*前月無支出/).length).toBeGreaterThan(0);
    await act(async () => finishOld(fixture));
    expect(screen.getAllByText(/增加.*123.*前月無支出/).length).toBeGreaterThan(0);
  });

  const tx = (id: string, amount: number, note: string, source = "manual") => ({
    id, user_id: "user-1", date: "2026-04-09", amount, category_id: "cat-food", payment_method_id: "pm-cash",
    note, source, source_text: null, source_id: null, metadata: {},
    categoryGroupName: "個人", categoryName: "飲食", paymentMethodName: "現金",
  });

  it("預設顯示上個月，並在最上面給白話結論", async () => {
    const { getTodayInTaipei, shiftMonth, toMonthId } = await import("@/lib/utils");
    render(createElement(ReportsPage));

    expect(await screen.findByText("這個月的結論")).toBeInTheDocument();
    expect(fetchReportsData.mock.calls[0][1]).toBe(shiftMonth(toMonthId(getTodayInTaipei()), -1));
    expect(screen.getByText(/花了 \$18,200，比預算少 \$11,800。/)).toBeInTheDocument();
  });

  it("大筆支出可以點開看每一筆，固定費用不算大筆", async () => {
    const fixture = await fetchReportsData();
    fetchReportsData.mockResolvedValue({
      ...fixture,
      transactions: [tx("t-fridge", 84200, "新冰箱"), tx("t-rent", 35000, "房租", "recurring"), tx("t-lunch", 120, "午餐")],
    });
    render(createElement(ReportsPage));

    const toggle = await screen.findByRole("button", { name: /大筆支出 1 筆/ });
    expect(screen.queryByText("新冰箱")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText("新冰箱")).toBeInTheDocument();
    expect(screen.getByText("其他最大的幾筆")).toBeInTheDocument();
  });

  it("花費對預算的每一項可以點開看明細，圓餅圖的大項可以點開看小項", async () => {
    const fixture = await fetchReportsData();
    fetchReportsData.mockResolvedValue({ ...fixture, transactions: [tx("t-lunch", 120, "午餐便當")] });
    render(createElement(ReportsPage));

    fireEvent.click(await screen.findByRole("button", { name: /花了 \$4,200，預算 \$6,000，還剩 \$1,800/ }));
    expect(screen.getAllByText("午餐便當").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /個人/ }));
    expect(screen.getByTestId("report-group-detail")).toHaveTextContent("飲食");
  });

  it("shows a retryable error without displaying stale charts", async () => {
    fetchReportsData.mockRejectedValueOnce(new Error("page failed"));
    render(createElement(ReportsPage));
    expect(await screen.findByRole("button", { name: "重試" })).toBeInTheDocument();
    expect(screen.queryByText("支出分布")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByText("支出分布")).toBeInTheDocument();
  });
});
