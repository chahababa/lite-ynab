import { AGENT_TOOLS, AgentToolError, type AgentToolContext } from "./agentMcpTools";

/**
 * 最小的 MCP 伺服器（Streamable HTTP、無狀態）：只支援工具（tools），
 * 每個 POST 是一則 JSON-RPC 訊息，直接回 JSON，不開串流、不記 session。
 */

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = [
  "這是 Matt 的個人記帳本（Lite YNAB），金額單位是新台幣元。",
  "記帳或改預算前先用 list_options 取得分類與付款方式的正確名稱。",
  "固定費用（房租、訂閱）每月記帳時一定要帶 dedupeKey（例如 rent-2026-12），避免重複記帳；不確定記了沒，先用 list_transactions 查。",
  "只能修改 agent 自己記的交易；不能刪除交易。記錯請用 update_transaction 修正。",
  "使用者要調整分類時：新增用 add_category，搬到別的大項或改名用 update_category，大項改名用 rename_group。只有使用者明確說要新增大項時才帶 createGroup: true。刪除只限從沒用過的小項與空的大項，其他情況請使用者自己在 App 處理。",
].join("\n");

type JsonRpcId = string | number | null;
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

const failure = (id: JsonRpcId, code: number, message: string): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });
const success = (id: JsonRpcId, result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function callTool(params: unknown, context: AgentToolContext) {
  const name = isObject(params) ? params.name : undefined;
  const tool = AGENT_TOOLS.find((candidate) => candidate.name === name);
  if (!tool) return null;

  const args = isObject(params) && isObject(params.arguments) ? params.arguments : {};
  try {
    const result = await tool.run(args, context);
    return { content: [{ type: "text", text: JSON.stringify(result) }], isError: false };
  } catch (error) {
    if (error instanceof AgentToolError) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
    // 資料庫等內部錯誤只記在伺服器端，不把細節回給 agent。
    console.error(`[mcp] tool ${tool.name} failed`, error);
    return { content: [{ type: "text", text: "記帳系統發生錯誤，這次沒有完成。請稍後再試。" }], isError: true };
  }
}

/** 處理一則 JSON-RPC 訊息。通知（沒有 id）回傳 null。 */
export async function handleMcpMessage(message: unknown, context: AgentToolContext): Promise<JsonRpcResponse | null> {
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return failure(null, -32600, "Invalid Request");
  }
  const isNotification = !("id" in message);
  const id = (message.id ?? null) as JsonRpcId;
  if (isNotification) return null;

  switch (message.method) {
    case "initialize": {
      const requested = isObject(message.params) ? message.params.protocolVersion : undefined;
      const protocolVersion =
        typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
      return success(id, {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "lite-ynab", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return success(id, {});
    case "tools/list":
      return success(id, {
        tools: AGENT_TOOLS.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: { readOnlyHint: tool.readOnly, destructiveHint: false },
        })),
      });
    case "tools/call": {
      const result = await callTool(message.params, context);
      return result ? success(id, result) : failure(id, -32602, "Unknown tool");
    }
    default:
      return failure(id, -32601, "Method not found");
  }
}
