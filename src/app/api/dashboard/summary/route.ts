import { NextResponse } from "next/server";

import { isBearerAuthorized } from "@/lib/cronAuth";
import { fetchDashboardSummary } from "@/lib/dashboardSummaryServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 唯讀的財務摘要，給個人儀表板用。
 * - 只接受 GET，而且必須帶 `Authorization: Bearer <DASHBOARD_READ_SECRET>`。
 * - 用獨立的密鑰（不是 CRON_SECRET），外洩時只影響這個唯讀窗口，也能單獨更換。
 * - 沒設定 DASHBOARD_READ_SECRET 時一律拒絕。
 */
export async function GET(request: Request) {
  if (!isBearerAuthorized(request, process.env.DASHBOARD_READ_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  const userId = process.env.LITEYNAB_USER_ID?.trim();
  if (!userId) {
    return NextResponse.json(
      { error: "Missing LITEYNAB_USER_ID; dashboard summary requires explicit tenant scope" },
      { status: 500, headers: NO_STORE },
    );
  }

  try {
    const summary = await fetchDashboardSummary({ userId });
    return NextResponse.json(summary, { headers: NO_STORE });
  } catch (error) {
    // 詳細原因只記在伺服器端，不回傳資料庫的錯誤內容。
    console.error("[dashboard-summary] failed", error);
    return NextResponse.json({ error: "Dashboard summary failed" }, { status: 500, headers: NO_STORE });
  }
}
