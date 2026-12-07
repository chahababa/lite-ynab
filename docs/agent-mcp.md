# 給 AI agent 接的 MCP 入口

讓外部 AI agent（例如 Grok）直接查帳、記帳、調整預算。真正的帳本在 Supabase；Google Sheet 與 Notion 只是備份與報表，寫進去不會回到帳本，所以 agent 一律走這個入口。

## 接法

- 網址：`https://ynab.hoochuu.com.tw/api/mcp`
- 傳輸方式：Streamable HTTP（每次一個 POST，直接回 JSON；沒有 session、沒有串流）
- 驗證：`Authorization: Bearer <AGENT_MCP_SECRET>`。只能填一個 token 的平台直接填密鑰本身也可以。
- 密鑰放在 Railway `lite-ynab` 服務的環境變數 `AGENT_MCP_SECRET`。沒設定時入口一律回 401（等於關閉）。

xAI API 的寫法（Responses API 的 `tools`）：

```json
{
  "type": "mcp",
  "server_url": "https://ynab.hoochuu.com.tw/api/mcp",
  "server_label": "lite-ynab",
  "authorization": "<AGENT_MCP_SECRET>"
}
```

欄位名稱以 xAI 官方文件為準：https://docs.x.ai/developers/tools/remote-mcp

## 工具

| 工具 | 作用 | 會寫資料 |
|---|---|---|
| `list_options` | 列出分類（大項/小項）與付款方式 | 否 |
| `list_transactions` | 查交易，預設本月，最多 100 筆 | 否 |
| `get_month_summary` | 某個月各分類的預算、已花、剩餘與收入 | 否 |
| `add_transaction` | 記一筆支出 | 是 |
| `update_transaction` | 修改 agent 自己記的一筆交易 | 是 |
| `set_budget` | 設定某分類某個月的預算（整個覆蓋） | 是 |

刻意沒有的：刪除交易、新增／改名／刪除分類、修改手動記帳或刷卡匯入的交易。

## 規則

- 金額是新台幣整數；日期是 `YYYY-MM-DD`，不填就是台北時間的今天。
- 分類建議寫成「大項/小項」。只寫小項而剛好有同名的，工具會要求指定大項。
- **固定費用一定要帶 `dedupeKey`**，例如 `rent-2026-12`、`netflix-2026-12`。同一個 `dedupeKey` 只會記一次，重複呼叫會回傳已經存在的那一筆（`duplicate: true`），不會重複記帳。
- agent 記的帳在資料庫裡是 `source = 'hermes'`、`source_id = 'mcp:<dedupeKey>'`，跟既有的 Hermes 文字記帳同一類，會照常進每日備份與報表。
- 輸入有問題（找不到分類、金額不對）時，工具會用中文回覆原因，而且不會寫入任何資料。

## 給 agent 的固定費用指示範例

> 每月 10 號記房租：先呼叫 `list_transactions` 確認本月沒有房租，再呼叫 `add_transaction`，`dedupeKey` 用 `rent-YYYY-MM`。金額有變動時先問我，確認後才記。記完告訴我記了什麼。

## 啟用與停用

1. Matt 自己產生一組夠長的隨機密鑰，貼到 Railway `lite-ynab` 服務的 `AGENT_MCP_SECRET`（Railway 會自動重新部署），同一組貼給 agent，並存到 Notion「API 金鑰管理」。
2. 要停用或懷疑外洩：在 Railway 刪掉或換掉 `AGENT_MCP_SECRET`。
