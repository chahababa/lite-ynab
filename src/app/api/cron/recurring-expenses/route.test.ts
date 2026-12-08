import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runRecurringExpenses: vi.fn(),
  sendHealthAlertToTelegram: vi.fn(),
  createMonthlyReportServiceClient: vi.fn(() => ({ fake: true })),
}));

vi.mock("@/lib/recurringExpensesServer", () => ({ runRecurringExpenses: mocks.runRecurringExpenses }));
vi.mock("@/lib/healthAlert", () => ({ sendHealthAlertToTelegram: mocks.sendHealthAlertToTelegram }));
vi.mock("@/lib/monthlyExpenseReportServer", () => ({ createMonthlyReportServiceClient: mocks.createMonthlyReportServiceClient }));

const call = (secret: string | null = "secret") =>
  new Request("https://lite-ynab.test/api/cron/recurring-expenses", {
    method: "POST",
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
  });

describe("recurring expenses cron", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T00:00:00Z")); // 台北 12/10 08:00
    vi.stubEnv("CRON_SECRET", "secret");
    vi.stubEnv("LITEYNAB_USER_ID", "tenant-1");
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.runRecurringExpenses.mockReset().mockResolvedValue({ posted: [], reminders: [], failed: [] });
    mocks.sendHealthAlertToTelegram.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("沒有授權時什麼都不做", async () => {
    const { POST } = await import("./route");
    expect((await POST(call(null))).status).toBe(401);
    expect((await POST(call("wrong"))).status).toBe(401);
    expect(mocks.runRecurringExpenses).not.toHaveBeenCalled();
  });

  it("沒設定使用者時不執行", async () => {
    vi.stubEnv("LITEYNAB_USER_ID", "");
    const { POST } = await import("./route");
    expect((await POST(call())).status).toBe(500);
    expect(mocks.runRecurringExpenses).not.toHaveBeenCalled();
  });

  it("沒有到期的費用時不發通知", async () => {
    const { POST } = await import("./route");
    const response = await POST(call());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, posted: 0, reminders: 0, failed: 0, notified: false });
    expect(mocks.runRecurringExpenses).toHaveBeenCalledWith({ supabase: { fake: true }, userId: "tenant-1", today: "2026-12-10" });
    expect(mocks.sendHealthAlertToTelegram).not.toHaveBeenCalled();
  });

  it("記了帳就發 Telegram，回應只帶筆數", async () => {
    mocks.runRecurringExpenses.mockResolvedValue({ posted: [{ name: "房租", amount: 35000, date: "2026-12-10" }], reminders: [], failed: [] });
    const { POST } = await import("./route");
    const response = await POST(call());
    expect(await response.json()).toEqual({ ok: true, posted: 1, reminders: 0, failed: 0, notified: true });
    expect(mocks.sendHealthAlertToTelegram).toHaveBeenCalledWith(expect.stringContaining("房租 $35,000"));
  });

  it("通知失敗不算失敗；有沒記成功的才回 500", async () => {
    mocks.runRecurringExpenses.mockResolvedValue({ posted: [{ name: "房租", amount: 35000, date: "2026-12-10" }], reminders: [], failed: [] });
    mocks.sendHealthAlertToTelegram.mockRejectedValue(new Error("telegram down"));
    const { POST } = await import("./route");
    const okResponse = await POST(call());
    expect(okResponse.status).toBe(200);
    expect(await okResponse.json()).toMatchObject({ ok: true, posted: 1, notified: false });

    mocks.runRecurringExpenses.mockResolvedValue({ posted: [], reminders: [], failed: ["房租"] });
    expect((await POST(call())).status).toBe(500);

    mocks.runRecurringExpenses.mockRejectedValue(new Error("db down"));
    const failed = await POST(call());
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ ok: false, error: "Run failed" });
  });
});
