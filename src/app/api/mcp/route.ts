import { NextResponse } from "next/server";

import { handleMcpMessage } from "@/lib/agentMcp";
import { isTokenAuthorized } from "@/lib/cronAuth";
import { createMonthlyReportServiceClient } from "@/lib/monthlyExpenseReportServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 給外部 AI agent 接的 MCP 入口（Streamable HTTP）。
 * - 必須帶 `Authorization: Bearer <AGENT_MCP_SECRET>`（沒有 Bearer 前綴也接受）；這組密鑰獨立於其他密鑰，可單獨更換。
 * - 沒設定 AGENT_MCP_SECRET 時一律回 401（等於功能關閉）。
 * - 固定只讀寫 LITEYNAB_USER_ID 的資料。
 */
export async function POST(request: Request) {
  if (!isTokenAuthorized(request, process.env.AGENT_MCP_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  const userId = process.env.LITEYNAB_USER_ID?.trim();
  if (!userId) {
    return NextResponse.json({ error: "Missing LITEYNAB_USER_ID" }, { status: 500, headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: NO_STORE },
    );
  }

  const context = { supabase: createMonthlyReportServiceClient(), userId };

  if (Array.isArray(body)) {
    const responses = [];
    for (const message of body) {
      const response = await handleMcpMessage(message, context);
      if (response) responses.push(response);
    }
    if (responses.length === 0) return new Response(null, { status: 202, headers: NO_STORE });
    return NextResponse.json(responses, { headers: NO_STORE });
  }

  const response = await handleMcpMessage(body, context);
  if (!response) return new Response(null, { status: 202, headers: NO_STORE });
  return NextResponse.json(response, { headers: NO_STORE });
}

// 這個伺服器不主動推送訊息，也沒有 session，所以不提供 GET 串流與 DELETE。
function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: "POST", ...NO_STORE } });
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
