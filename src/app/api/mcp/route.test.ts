import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ handleMcpMessage: vi.fn(), createClient: vi.fn(() => ({ fake: true })) }));
vi.mock("@/lib/agentMcp", () => ({ handleMcpMessage: mocks.handleMcpMessage }));
vi.mock("@/lib/monthlyExpenseReportServer", () => ({ createMonthlyReportServiceClient: mocks.createClient }));

import * as route from "./route";

const SECRET = "test-mcp-secret";

function post(body: unknown, headers: Record<string, string> = { authorization: `Bearer ${SECRET}` }) {
  return new Request("https://example.test/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/mcp", () => {
  beforeEach(() => {
    vi.stubEnv("AGENT_MCP_SECRET", SECRET);
    vi.stubEnv("CRON_SECRET", "test-cron-secret");
    vi.stubEnv("HERMES_WEBHOOK_SECRET", "test-hermes-secret");
    vi.stubEnv("LITEYNAB_USER_ID", "user-1");
    mocks.handleMcpMessage.mockReset();
    mocks.createClient.mockClear();
    mocks.handleMcpMessage.mockResolvedValue({ jsonrpc: "2.0", id: 1, result: {} });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("passes the message to the handler scoped to the configured user", async () => {
    const message = { jsonrpc: "2.0", id: 1, method: "ping" };
    const response = await route.POST(post(message));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.handleMcpMessage).toHaveBeenCalledWith(message, { supabase: { fake: true }, userId: "user-1" });
  });

  it.each([
    ["no header", {}],
    ["wrong secret", { authorization: "Bearer nope" }],
    ["the cron secret", { authorization: "Bearer test-cron-secret" }],
    ["the Hermes secret", { authorization: "Bearer test-hermes-secret" }],
    ["basic auth", { authorization: `Basic ${SECRET}` }],
    ["empty header", { authorization: "" }],
  ])("rejects %s with 401 before touching anything", async (_label, headers) => {
    const response = await route.POST(post({ jsonrpc: "2.0", id: 1, method: "ping" }, headers as Record<string, string>));

    expect(response.status).toBe(401);
    expect(mocks.handleMcpMessage).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("also accepts the secret without the Bearer prefix (some agent platforms send it bare)", async () => {
    const response = await route.POST(post({ jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: SECRET }));

    expect(response.status).toBe(200);
  });

  it("is switched off while AGENT_MCP_SECRET is not set", async () => {
    vi.stubEnv("AGENT_MCP_SECRET", "");

    const response = await route.POST(post({ jsonrpc: "2.0", id: 1, method: "ping" }, { authorization: "Bearer " }));

    expect(response.status).toBe(401);
  });

  it("refuses to run without a configured user", async () => {
    vi.stubEnv("LITEYNAB_USER_ID", "");

    const response = await route.POST(post({ jsonrpc: "2.0", id: 1, method: "ping" }));

    expect(response.status).toBe(500);
    expect(mocks.handleMcpMessage).not.toHaveBeenCalled();
  });

  it("answers 202 with no body for notifications", async () => {
    mocks.handleMcpMessage.mockResolvedValue(null);

    const response = await route.POST(post({ jsonrpc: "2.0", method: "notifications/initialized" }));

    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  });

  it("reports a parse error for a body that is not JSON", async () => {
    const response = await route.POST(post("not json"));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: -32700 } });
  });

  it("does not offer GET or DELETE", () => {
    expect(route.GET().status).toBe(405);
    expect(route.DELETE().status).toBe(405);
  });
});
