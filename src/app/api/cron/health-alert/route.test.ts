import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchRecentCtbcBatches: vi.fn(),
  sendHealthAlertToTelegram: vi.fn(),
}));

vi.mock("@/lib/healthAlert", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/healthAlert")>()),
  fetchRecentCtbcBatches: mocks.fetchRecentCtbcBatches,
  sendHealthAlertToTelegram: mocks.sendHealthAlertToTelegram,
}));

const call = (query = "", secret: string | null = "secret") =>
  new Request(`https://lite-ynab.test/api/cron/health-alert${query}`, {
    method: "POST",
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });

describe("health alert cron", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T19:35:00Z")); // 台北 12/7 03:35
    vi.stubEnv("CRON_SECRET", "secret");
    vi.stubEnv("LITEYNAB_USER_ID", "tenant-1");
    vi.stubEnv("CTBC_INBOX_ENABLED", "true");
    mocks.fetchRecentCtbcBatches.mockReset().mockResolvedValue([
      { slot_date: "2026-12-06", status: "ready_for_review", error_code: null, last_success_at: "2026-12-06T09:02:00Z" },
    ]);
    mocks.sendHealthAlertToTelegram.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("沒有授權時不讀資料也不發通知", async () => {
    const { POST } = await import("./route");
    const response = await POST(call("?backup=failure", null));
    expect(response.status).toBe(401);
    expect(mocks.fetchRecentCtbcBatches).not.toHaveBeenCalled();
    expect(mocks.sendHealthAlertToTelegram).not.toHaveBeenCalled();
  });

  it("拒絕不認得的備份狀態", async () => {
    const { POST } = await import("./route");
    const response = await POST(call("?backup=whatever"));
    expect(response.status).toBe(400);
    expect(mocks.sendHealthAlertToTelegram).not.toHaveBeenCalled();
  });

  it("一切正常時不發通知", async () => {
    const { POST } = await import("./route");
    const response = await POST(call("?backup=success"));
    expect(await response.json()).toEqual({ ok: true, problems: 0, notified: false });
    expect(mocks.sendHealthAlertToTelegram).not.toHaveBeenCalled();
  });

  it("備份失敗時發通知", async () => {
    const { POST } = await import("./route");
    const response = await POST(call("?backup=failure"));
    expect(await response.json()).toEqual({ ok: true, problems: 1, notified: true });
    expect(mocks.sendHealthAlertToTelegram.mock.calls[0][0]).toContain("每日備份沒有完成");
  });

  it("昨天收信失敗時發通知", async () => {
    mocks.fetchRecentCtbcBatches.mockResolvedValue([
      { slot_date: "2026-12-06", status: "failed", error_code: "retry_budget_exhausted", last_success_at: null },
    ]);
    const { POST } = await import("./route");
    const response = await POST(call("?backup=success"));
    expect(await response.json()).toEqual({ ok: true, problems: 1, notified: true });
    expect(mocks.sendHealthAlertToTelegram.mock.calls[0][0]).toContain("12/6 失敗");
  });

  it("沒有啟用刷卡收信時不讀收信狀態", async () => {
    vi.stubEnv("CTBC_INBOX_ENABLED", "");
    const { POST } = await import("./route");
    const response = await POST(call("?backup=success"));
    expect(await response.json()).toEqual({ ok: true, problems: 0, notified: false });
    expect(mocks.fetchRecentCtbcBatches).not.toHaveBeenCalled();
  });

  it("讀不到收信狀態時也要通知", async () => {
    mocks.fetchRecentCtbcBatches.mockRejectedValue(new Error("db down: secret detail"));
    const { POST } = await import("./route");
    const response = await POST(call("?backup=success"));
    expect(await response.json()).toEqual({ ok: true, problems: 1, notified: true });
    expect(mocks.sendHealthAlertToTelegram.mock.calls[0][0]).not.toContain("secret detail");
  });

  it("通知發不出去時回 500，且不洩漏原因", async () => {
    mocks.sendHealthAlertToTelegram.mockRejectedValue(new Error("telegram token abc"));
    const { POST } = await import("./route");
    const response = await POST(call("?backup=failure"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("abc");
  });
});
