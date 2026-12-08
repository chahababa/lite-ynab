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
| `list_options` | 列出大項、分類（大項/小項）與付款方式 | 否 |
| `list_transactions` | 查交易，預設本月，最多 100 筆 | 否 |
| `get_month_summary` | 某個月各分類的預算、已花、剩餘與收入。合計只算個人的部分；標成「不算進個人統計」的大項（例如公司帳）會標 `excludedFromStats`，另外加總在 `excludedSpent` | 否 |
| `add_transaction` | 記一筆支出 | 是 |
| `update_transaction` | 修改 agent 自己記的一筆交易 | 是 |
| `set_budget` | 設定某分類某個月的預算（整個覆蓋） | 是 |
| `list_fixed_expenses` | 列出固定費用設定，以及每一條這個月的狀態（已記／還沒到期／等確認金額…） | 否 |
| `save_fixed_expense` | 新增或修改一條固定費用（改金額、改日期、暫停） | 是 |
| `add_category` | 在大項底下新增小項；帶 `createGroup: true` 可以同時新增大項，這時可再帶 `excludeFromStats: true` 讓新大項不算進個人統計 | 是 |
| `update_category` | 把小項搬到另一個大項，或改名 | 是 |
| `rename_group` | 大項改名 | 是 |
| `set_group_exclude_from_stats` | 設定現有的大項要不要「不算進個人統計」（例如公司帳、家人的附卡）；只改開關，不動交易與預算，回傳修改前後的值 | 是 |
| `delete_category` | 刪除「從來沒用過」的小項 | 是 |
| `delete_group` | 刪除「底下沒有小項」的大項 | 是 |

刻意沒有的：刪除交易、刪除固定費用、刪除用過的分類、修改手動記帳或刷卡匯入的交易。

## 規則

- 金額是新台幣整數；日期是 `YYYY-MM-DD`，不填就是台北時間的今天。
- 分類建議寫成「大項/小項」。只寫小項而剛好有同名的，工具會要求指定大項。
- **agent 自己記的週期性支出一定要帶 `dedupeKey`**，例如 `netflix-2026-12`。同一個 `dedupeKey` 只會記一次，重複呼叫會回傳已經存在的那一筆（`duplicate: true`），不會重複記帳。
- agent 記的帳在資料庫裡是 `source = 'hermes'`、`source_id = 'mcp:<dedupeKey>'`，跟既有的 Hermes 文字記帳同一類，會照常進每日備份與報表。
- 輸入有問題（找不到分類、金額不對）時，工具會用中文回覆原因，而且不會寫入任何資料。

## 調整分類（2026-12-08 新增）

- 搬移或改名只是改分類本身：已經記的帳、各月預算、固定費用、刷卡自動歸類規則都連在同一個小項上，會跟著走，不會遺失。
- 新增大項一定要同時給第一個小項（`add_category` 帶 `createGroup: true`），因為 App 只顯示底下有小項的大項。沒帶 `createGroup` 而大項不存在時會拒絕，避免打錯字就多出一個大項。
- 同一個大項底下不能有同名的小項；搬過去會撞名時要同時用 `newName` 改名。名稱最多 30 字，不能含「/」。
- 刪除很保守：資料庫設計是刪分類會連帶刪掉它的交易，所以 `delete_category` 只要該小項有任何交易、固定費用或自動歸類規則就拒絕；`delete_group` 只刪空的大項。用過的分類要刪，請 Matt 自己在 App 的預算分配頁操作。
- 沒有調整排序的工具；新增或搬過去的小項排在該大項最後面。

## 固定費用

房租這類每月固定的費用，設定在帳本的「固定費用」裡，由系統每天早上自動記帳（同一條費用一個月只記一次），**agent 不需要、也不應該再用 `add_transaction` 重複記**。agent 的角色是在有變化時調整設定：

- 查目前設定與這個月記了沒：`list_fixed_expenses`
- 金額變了（例如房租調漲）：`save_fixed_expense`，`name` 填既有名稱、只帶 `amount`。只影響還沒記的月份，已經記的帳不會變。
- 暫停／恢復：`save_fixed_expense` 帶 `enabled: false`／`true`。
- 新增一條：`save_fixed_expense` 帶 `name`、`amount`、`dayOfMonth`、`category`、`paymentMethod`；金額每月不同的帶 `amountMode: "variable"`（到期只提醒使用者，不會自動入帳）。

給 agent 的指示範例：

> 我的固定費用（房租等）由帳本自動記，你不要自己記。我跟你說金額或日期有變的時候，先用 `list_fixed_expenses` 確認是哪一條，再用 `save_fixed_expense` 改，改完告訴我改之前和改之後的內容。

不在固定費用裡、偶爾才有的固定支出，仍然可以用 `add_transaction` 加 `dedupeKey`（例如 `insurance-2026`）來記。

## 啟用與停用

1. Matt 自己產生一組夠長的隨機密鑰，貼到 Railway `lite-ynab` 服務的 `AGENT_MCP_SECRET`（Railway 會自動重新部署），同一組貼給 agent，並存到 Notion「API 金鑰管理」。
2. 要停用或懷疑外洩：在 Railway 刪掉或換掉 `AGENT_MCP_SECRET`。
