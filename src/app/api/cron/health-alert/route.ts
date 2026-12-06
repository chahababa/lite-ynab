import { NextResponse } from "next/server";

import { isCronAuthorized } from "@/lib/cronAuth";
import {
  BACKUP_STATUSES,
  evaluateHealth,
  fetchRecentCtbcBatches,
  formatHealthAlert,
  sendHealthAlertToTelegram,
  taipeiDate,
  type BackupStatus,
  type CtbcBatchHealthRow,
} from "@/lib/healthAlert";

export const runtime = "nodejs";

// 每日備份排程跑完後呼叫（不論成功或失敗）。有問題才發 Telegram；回應只帶問題數。
export async function POST(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const rawBackup = new URL(request.url).searchParams.get("backup");
  if (rawBackup !== null && !BACKUP_STATUSES.includes(rawBackup as BackupStatus)) {
    return NextResponse.json({ ok: false, error: "Invalid backup status" }, { status: 400 });
  }
  const backupStatus = rawBackup as BackupStatus | null;

  const problems: string[] = [];
  let ctbcBatches: CtbcBatchHealthRow[] | null = null;
  if (process.env.CTBC_INBOX_ENABLED === "true") {
    try {
      ctbcBatches = await fetchRecentCtbcBatches({ userId: process.env.LITEYNAB_USER_ID ?? "" });
    } catch {
      problems.push("讀不到刷卡通知收信的狀態，無法確認今天是否正常。");
    }
  }
  problems.push(...evaluateHealth({ backupStatus, ctbcBatches, today: taipeiDate() }));

  if (problems.length === 0) return NextResponse.json({ ok: true, problems: 0, notified: false });

  try {
    await sendHealthAlertToTelegram(formatHealthAlert(problems));
  } catch {
    return NextResponse.json({ ok: false, problems: problems.length, notified: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true, problems: problems.length, notified: true });
}
