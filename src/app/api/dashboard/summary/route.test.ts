import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchDashboardSummary: vi.fn() }));
vi.mock("@/lib/dashboardSummaryServer", () => ({ fetchDashboardSummary: mocks.fetchDashboardSummary }));

import * as route from "./route";

const SECRET = "test-dashboard-secret";
const SUMMARY = { asOf: "2026-11-18", week: { start: "2026-11-16", end: "2026-11-22", spent: 750 } };

function request(headers: Record<string, string> = {}) {
  return new Request("https://example.test/api/dashboard/summary", { headers });
}

describe("GET /api/dashboard/summary", () => {
  beforeEach(() => {
    vi.stubEnv("DASHBOARD_READ_SECRET", SECRET);
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    vi.stubEnv("LITEYNAB_USER_ID", "user-1");
    mocks.fetchDashboardSummary.mockReset();
    mocks.fetchDashboardSummary.mockResolvedValue(SUMMARY);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns the summary for the configured tenant when the bearer secret matches", async () => {
    const response = await route.GET(request({ authorization: `Bearer ${SECRET}` }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SUMMARY);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.fetchDashboardSummary).toHaveBeenCalledWith({ userId: "user-1" });
  });

  it.each([
    ["no header", {}],
    ["wrong secret", { authorization: "Bearer nope" }],
    ["secret without Bearer prefix", { authorization: SECRET }],
    ["basic auth", { authorization: `Basic ${SECRET}` }],
    ["empty bearer", { authorization: "Bearer " }],
    ["the cron secret (a different key)", { authorization: "Bearer test-cron-secret" }],
  ])("rejects %s with 401 and does not read any data", async (_label, headers) => {
    const response = await route.GET(request(headers as Record<string, string>));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.fetchDashboardSummary).not.toHaveBeenCalled();
  });

  it("rejects everything when DASHBOARD_READ_SECRET is not configured", async () => {
    vi.stubEnv("DASHBOARD_READ_SECRET", "");
    const response = await route.GET(request({ authorization: "Bearer " }));

    expect(response.status).toBe(401);
    expect(mocks.fetchDashboardSummary).not.toHaveBeenCalled();
  });

  it("fails closed when the tenant is not configured", async () => {
    vi.stubEnv("LITEYNAB_USER_ID", "  ");
    const response = await route.GET(request({ authorization: `Bearer ${SECRET}` }));

    expect(response.status).toBe(500);
    expect(mocks.fetchDashboardSummary).not.toHaveBeenCalled();
  });

  it("hides database error details from the response", async () => {
    mocks.fetchDashboardSummary.mockRejectedValue(new Error("relation \"transactions\" does not exist"));
    const response = await route.GET(request({ authorization: `Bearer ${SECRET}` }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Dashboard summary failed" });
  });

  it("only exposes GET, so nothing can be written through this route", () => {
    expect(Object.keys(route).filter((name) => ["POST", "PUT", "PATCH", "DELETE"].includes(name))).toEqual([]);
  });
});
