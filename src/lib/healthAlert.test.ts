import { describe, expect, it } from "vitest";

import { evaluateHealth, formatHealthAlert, taipeiDate, type CtbcBatchHealthRow } from "./healthAlert";

const ok = (slot_date: string): CtbcBatchHealthRow => ({
  slot_date, status: "ready_for_review", error_code: null, last_success_at: `${slot_date}T09:02:00Z`,
});
const failed = (slot_date: string): CtbcBatchHealthRow => ({
  slot_date, status: "retry_expired", error_code: "retry_expired", last_success_at: null,
});

describe("每日健康檢查", () => {
  it("備份成功、昨天收信成功時沒有問題", () => {
    expect(evaluateHealth({ backupStatus: "success", ctbcBatches: [ok("2026-12-06"), ok("2026-12-05")], today: "2026-12-07" })).toEqual([]);
  });

  it("備份失敗或被取消時回報", () => {
    for (const backupStatus of ["failure", "cancelled"] as const) {
      const problems = evaluateHealth({ backupStatus, ctbcBatches: null, today: "2026-12-07" });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("每日備份沒有完成");
    }
  });

  it("備份排程關閉（skipped）或沒帶狀態時不當成失敗", () => {
    expect(evaluateHealth({ backupStatus: "skipped", ctbcBatches: null, today: "2026-12-07" })).toEqual([]);
    expect(evaluateHealth({ backupStatus: null, ctbcBatches: null, today: "2026-12-07" })).toEqual([]);
  });

  it("昨天的收信批次沒有成功時回報日期與錯誤代碼", () => {
    const problems = evaluateHealth({ backupStatus: "success", ctbcBatches: [failed("2026-12-06"), ok("2026-12-05")], today: "2026-12-07" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("12/6 失敗");
    expect(problems[0]).toContain("retry_expired");
  });

  it("昨天完全沒有收信批次時回報沒有執行", () => {
    const problems = evaluateHealth({ backupStatus: "success", ctbcBatches: [ok("2026-12-04")], today: "2026-12-07" });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("12/6 沒有執行");
    expect(problems[0]).toContain("12/4");
  });

  it("今天還沒結束的批次不列入判斷", () => {
    expect(evaluateHealth({ backupStatus: "success", ctbcBatches: [failed("2026-12-07"), ok("2026-12-06")], today: "2026-12-07" })).toEqual([]);
  });

  it("從來沒有收信批次時不回報", () => {
    expect(evaluateHealth({ backupStatus: "success", ctbcBatches: [], today: "2026-12-07" })).toEqual([]);
  });

  it("兩邊都有問題時一起列出", () => {
    const problems = evaluateHealth({ backupStatus: "failure", ctbcBatches: [failed("2026-12-06")], today: "2026-12-07" });
    expect(problems).toHaveLength(2);
    const text = formatHealthAlert(problems);
    expect(text.split("\n")).toHaveLength(3);
    expect(text).toContain("lite-ynab 每日檢查發現問題");
  });

  it("以台北時區換日", () => {
    expect(taipeiDate(new Date("2026-12-06T19:30:00Z"))).toBe("2026-12-07");
    expect(taipeiDate(new Date("2026-12-06T15:59:00Z"))).toBe("2026-12-06");
  });
});
