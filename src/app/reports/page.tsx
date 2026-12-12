"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet } from "lucide-react";

import { ReportCharts, spendingChangeLabel } from "@/components/ReportCharts";
import { BudgetVsActual, LargeExpenseCard, PaymentBars, ReportHeadline, TopExpenses } from "@/components/ReportInsights";
import { LoadingCard } from "@/components/LoadingCard";
import { MonthSwitcher } from "@/components/MonthSwitcher";
import { StateCard } from "@/components/StateCard";
import { Toast } from "@/components/Toast";
import { fetchReportsData } from "@/lib/data";
import { buildReportInsights, describeReport } from "@/lib/reportInsights";
import { toCsvCell, toHtmlTableCell } from "@/lib/spreadsheetSafety";
import { getSupabaseBrowserClient } from "@/lib/supabaseClient";
import type { ReportData, ToastState } from "@/lib/types";
import { formatMonthLabel, getTodayInTaipei, shiftMonth, toMonthId } from "@/lib/utils";

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "發生未預期的錯誤";
}

function createCsvContent(data: ReportData) {
  const rows: Array<Array<string | number>> = [
    ["報表區間", `${data.period.startMonthId} ~ ${data.period.endMonthId}`],
    ["比較區間", `${data.period.previousStartMonthId} ~ ${data.period.previousEndMonthId}`],
    ["收入", data.summary.income],
    ["已分配", data.summary.allocated],
    ["已支出", data.summary.spent],
    ["尚可分配", data.summary.unallocated],
    ["與上期差異", data.summary.deltaSpent],
    [],
    ["月份趨勢"],
    ["月份", "收入", "已分配", "已支出", "尚可分配"],
    ...data.trend.map((item) => [item.label, item.income, item.allocated, item.spent, item.unallocated]),
    [],
    ["細項分類"],
    ["分類", "已分配", "已支出", "剩餘", "上期支出", "差異", "交易筆數"],
    ...data.categories.map((item) => [item.name, item.allocated, item.spent, item.remaining, item.previousSpent, item.deltaSpent, item.transactionCount]),
    [],
    ["支付方式"],
    ["支付方式", "已支出", "占比", "上期支出", "差異", "交易筆數"],
    ...data.paymentMethods.map((item) => [item.name, item.spent, `${Math.round(item.share * 100)}%`, item.previousSpent, item.deltaSpent, item.transactionCount]),
  ];

  return "\ufeff" + rows.map((row) => row.map(toCsvCell).join(",")).join("\r\n");
}

function createExcelContent(data: ReportData) {
  const renderRows = (rows: Array<Array<string | number>>) =>
    rows
      .map(
        (row) =>
          `<tr>${row
            .map(
              (cell) =>
                `<td style="border:1px solid #666;padding:8px;">${toHtmlTableCell(cell)}</td>`,
            )
            .join("")}</tr>`,
      )
      .join("");

  return `
    <html>
      <head><meta charset="utf-8" /></head>
      <body>
        <table>${renderRows([
          ["報表區間", `${data.period.startMonthId} ~ ${data.period.endMonthId}`],
          ["收入", data.summary.income],
          ["已分配", data.summary.allocated],
          ["已支出", data.summary.spent],
          ["尚可分配", data.summary.unallocated],
        ])}</table>
      </body>
    </html>
  `;
}

function downloadBlob(content: BlobPart, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const router = useRouter();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  // 預設看上個月：那是最近一個已經結束、數字完整的月份。
  const [monthId, setMonthId] = useState(() => shiftMonth(toMonthId(getTodayInTaipei()), -1));
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [toast, setToast] = useState<ToastState>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<ReportData | null>(null);

  useEffect(() => {
    const timer = toast ? window.setTimeout(() => setToast(null), 2600) : undefined;
    return () => {
      if (timer) window.clearTimeout(timer);
    };
  }, [toast]);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        router.replace("/login");
      }
    });

    return () => subscription.unsubscribe();
  }, [router, supabase]);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setLoadError(null);

      try {
        const reportData = await fetchReportsData(supabase, monthId);
        if (!active) return;
        setData(reportData);
      } catch (error) {
        if (!active) return;
        const message =
          error instanceof Error && error.message === "AUTH_REQUIRED"
            ? "請先登入，才能查看報表。"
            : `載入報表失敗：${getErrorMessage(error)}`;
        setLoadError(message);
        setToast({ tone: "error", message });

        if (error instanceof Error && error.message === "AUTH_REQUIRED") {
          router.replace("/login");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [monthId, refreshTick, router, supabase]);

  function reload() {
    setRefreshTick((value) => value + 1);
  }

  const currentMonthId = toMonthId(getTodayInTaipei());
  const insights = useMemo(() => (data ? buildReportInsights(data) : null), [data]);

  function exportCsv() {
    if (!data) return;
    downloadBlob(createCsvContent(data), `reports-${monthId}.csv`, "text/csv;charset=utf-8;");
    setToast({ tone: "success", message: "報表 CSV 已匯出。" });
  }

  function exportExcel() {
    if (!data) return;
    downloadBlob(createExcelContent(data), `reports-${monthId}.xls`, "application/vnd.ms-excel;charset=utf-8;");
    setToast({ tone: "success", message: "報表 Excel 已匯出。" });
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 pb-[100px] sm:px-6 lg:px-8 font-sans text-on-surface">
      {toast ? <Toast message={toast.message} tone={toast.tone} /> : null}

      <section className="mx-auto w-full max-w-7xl space-y-5">
        <header className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div>
            <h1 className="text-headline-sm">報表分析</h1>
            <p className="mt-1 text-body-md text-on-surface-variant">先看結論，再點進去看細項。預設顯示上個月，可以用右邊切換月份。</p>
          </div>
          <MonthSwitcher
            monthId={monthId}
            onPrevious={() => setMonthId((value) => shiftMonth(value, -1))}
            onNext={() => setMonthId((value) => shiftMonth(value, 1))}
          />
        </header>

        {loading ? (
          <LoadingCard label="正在載入報表資料..." />
        ) : loadError ? (
          <StateCard title="載入報表失敗" description={loadError} tone="error" actionLabel="重試" onAction={reload} />
        ) : data && insights ? (
          <>
            {/* Export buttons */}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-badge border border-outline-variant bg-transparent px-4 text-body-sm text-on-surface transition-colors duration-m3-short hover:bg-on-surface/5 active:bg-on-surface/10 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Download className="h-4 w-4" />
                CSV
              </button>
              <button
                type="button"
                onClick={exportExcel}
                className="inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-badge border border-outline-variant bg-transparent px-4 text-body-sm text-on-surface transition-colors duration-m3-short hover:bg-on-surface/5 active:bg-on-surface/10 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </button>
            </div>

            <ReportHeadline
              insights={insights}
              lines={describeReport(insights, { monthLabel: formatMonthLabel(monthId), inProgress: monthId >= currentMonthId })}
              income={data.summary.income}
              changeLabel={spendingChangeLabel(data.summary.spent, data.summary.previousSpent)}
            />

            <LargeExpenseCard insights={insights} />

            <ReportCharts data={data} monthId={monthId} currentMonthId={currentMonthId} />

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <BudgetVsActual insights={insights} transactions={data.transactions ?? []} />
              <div className="min-w-0 space-y-5">
                <TopExpenses insights={insights} />
                <PaymentBars paymentMethods={data.paymentMethods} />
              </div>
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
}
