# DEPLOYMENT

Lite YNAB 目前部署於 `Railway`（2026-10-24 自 Zeabur 搬遷；舊網址 lite-ynab.zeabur.app 已於 2026-12 停止服務），資料庫與登入服務使用 `Supabase`。

正式網址：https://ynab.hoochuu.com.tw/

部署日期：2026-04-05

這份文件整理的是：
- 部署前檢查清單
- 正式環境準備流程
- Railway 現行部署方式
- Zeabur 部署步驟（歷史紀錄）
- 上線後驗證項目
- 實際部署踩坑紀錄

## 一、部署前 Checklist

在開始部署前，先確認以下項目：

- `npm run typecheck` 通過
- `npm run test` 通過
- 正式要使用的路由已確認
  - `/`
  - `/quick-entry`
  - `/budget-allocation`
  - `/budget-usage`
  - `/transactions`
  - `/reports`
- `/budget-allocation-compact` 已改為導向正式版 `/budget-allocation`
- `README.md`、`STATUS.md`、`CHANGELOG.md` 已更新
- 不再使用的試作文案已清掉
  - 例如 `試作版` 這種字樣不應留在正式 UI
- `.env.local` 只保留本機開發用，不要提交
- Supabase migrations 已整理好順序

## 二、正式環境需要的資料

正式部署至少需要這些環境變數：

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

若要啟用 v3.0「月初固定預算自動回復」排程，還需要：

```env
SUPABASE_SERVICE_ROLE_KEY=
CRON_SECRET=***
```

若要讓外部的個人儀表板讀取財務摘要（`GET /api/dashboard/summary`，唯讀），還需要：

```env
SUPABASE_SERVICE_ROLE_KEY=
LITEYNAB_USER_ID=
DASHBOARD_READ_SECRET=***
```

若要啟用 v3.1「月報自動分析 + Notion/Telegram 通知」，還需要：

```env
NOTION_API_KEY=***
NOTION_MONTHLY_REPORT_DATABASE_ID=3646f483-1a61-8191-8280-c2ab8ca8fa0c
TELEGRAM_BOT_TOKEN=***
TELEGRAM_CHAT_ID=***
# Hermes 文字記帳 webhook
HERMES_WEBHOOK_SECRET=***
# Google Sheets 月報匯出
GOOGLE_SHEET_ID=1bnq9psR6yWNvZv97n1t5zyZkqTf2PMNH8tLwnfoZm28
GOOGLE_SERVICE_ACCOUNT_EMAIL=***
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n"
# 選用；若未設定，月報 service role 會彙總目前可讀取的資料；Hermes endpoint 則需 request body 傳 userId。
LITEYNAB_USER_ID=
```


`SUPABASE_SERVICE_ROLE_KEY` 只能放在伺服器端環境變數，不可提交、不可以 `NEXT_PUBLIC_` 開頭。
`CRON_SECRET` 是外部排程呼叫 `/api/cron/recurring-expenses`（固定費用自動記帳，由 GitHub workflow `recurring-expenses.yml` 每天 08:00 台北時間呼叫，沿用 repository secret `DAILY_TRANSACTION_BACKUP_CRON_SECRET`；重複呼叫安全，失敗隔天會再試）、`/api/cron/monthly-budget-reset`、`/api/cron/monthly-expense-report` 與 `/api/cron/monthly-expense-report/sheets` 時使用的 Bearer token。
`DASHBOARD_READ_SECRET` 是個人儀表板呼叫 `/api/dashboard/summary` 時使用的 Bearer token。請另外產生一組，不要與 `CRON_SECRET` 共用：這樣外洩時只影響唯讀摘要，也可以單獨更換。沒有設定時該窗口一律回 401。
`AGENT_MCP_SECRET` 是外部 AI agent 呼叫 MCP 入口 `/api/mcp` 時使用的 token（見 `docs/agent-mcp.md`）。請另外產生一組，不要與其他密鑰共用；沒有設定時該入口一律回 401。這個入口可以寫入交易與預算，密鑰外洩時要立刻在 Railway 換掉。
`TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID`、`NOTION_API_KEY`、Google service account private key 不可提交到 repo、不可寫入 Notion 文件。
Google service account 必須被加入 `Lite YNAB 月報匯出` Google Sheet，且至少要有 Editor 權限。

## 三、Supabase 正式環境準備

1. 建立正式 Supabase 專案
2. 到 SQL Editor 或 migration 流程套用 migration。完整且最新的清單以 `supabase/migrations/` 與 README「本機啟動」為準；以下是 2026-04 首次部署當時的清單：

```text
202604020001_init_lite_ynab.sql
202604030001_fix_default_category_labels.sql
202604030002_fix_auth_function_user_id.sql
202604030003_translate_default_categories_to_zh_hant.sql
202604030004_add_budget_planning_groups_and_payment_methods.sql
202604030005_stop_recreating_deleted_default_categories.sql
202604110001_merge_duplicate_english_categories.sql
202605180001_monthly_auto_budget_reset.sql
```

3. 確認以下資料表與 RPC 已存在：

資料表：
- `category_groups`
- `categories`
- `payment_methods`
- `monthly_incomes`
- `budgets`
- `transactions`
- `budget_auto_adjustment_stats`

RPC：
- `bootstrap_default_category_groups()`
- `bootstrap_default_categories()`
- `bootstrap_default_payment_methods()`
- `initialize_monthly_budget(text)`
- `reset_monthly_auto_budgets(text)`

4. 在 Supabase 專案設定中取得：
- `Project URL`
- `anon public key`

## 四、Railway 部署（現行，2026-10-24 起）

- 來源：GitHub repo `chahababa/lite-ynab` 的 `main` 分支；**合併進 main 就會自動部署到正式站**
- 建置：repo 根目錄的 `Dockerfile`（由 `railway.json` 指定）；`NEXT_PUBLIC_*` 是建置期變數，改了要重新部署才生效
- 健康檢查：`/login`（未登入回 200；首頁 `/` 是 307 轉址，不適合當健檢）
- 網域：`ynab.hoochuu.com.tw`（PChome DNS 的 CNAME 指向 Railway）
- 環境變數名稱清單、影子驗證與網域切換步驟：見 `docs/railway-migration-20261023.md`
- 舊站 `lite-ynab.zeabur.app` 並行至 2026-12-01，之後收掉

### CTBC 收件匣 worker（第二個 Railway 服務）

- 同一個 repo、同一個 `Dockerfile`，但服務設定的 Config-as-code 路徑要改成 `railway.worker.json`（不開網頁埠，所以沒有健康檢查；`railway.json` 的 `/login` 健檢只給 web 服務用）
- 排程：`*/15 9-15 * * *`（UTC，等於台北 17:00–23:59 每 15 分鐘）。每次執行 `node scripts/ctbc-worker.mjs once`；未到 17:00 回 `not_due`，當天已完成則直接結束，失敗時下一輪依退避規則重試
- 需要的環境變數：`CTBC_COLLECTOR_ENABLED=true`、`CTBC_WORKER_CONFIG`、`CTBC_GMAIL_CLIENT_ID`、`CTBC_GMAIL_CLIENT_SECRET`、`CTBC_GMAIL_REFRESH_TOKEN`、`NEXT_PUBLIC_SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`、`LITEYNAB_USER_ID`
- Gmail 唯讀授權用 `node scripts/ctbc-gmail-auth.mjs <OAuth 用戶端 JSON 路徑>` 取得（JSON 必須放在 repo 之外）
- 授權失效時的症狀與處理（2026-12-06 發生過）：「刷卡待確認」顯示收信失敗、`ctbc_worker_attempts.error_code` 連續是 `provider_failed`、worker 紀錄只有 `failed`／`retry_budget_exhausted`。先到 Google Cloud 專案 `lite-ynab-ctbc` 的 OAuth 同意畫面確認發布狀態是「實際運作中」（「測試中」發出的授權七天就失效），再重跑上面的授權腳本、用收通知信的那個 Gmail 帳號同意，最後把新的 `CTBC_GMAIL_REFRESH_TOKEN` 更新到 worker 服務
- 收信只回看前三天的刷卡；停擺超過三天時，更早的刷卡不會自動補回，需要另外補收
- 正式資料庫要先有一筆 `ctbc_collector_scopes`（程式不會自動建立）
- web 服務另外加 `CTBC_INBOX_ENABLED=true` 才會顯示收件匣頁面

## 四之一、Zeabur 部署步驟（歷史紀錄，已不是現行流程）

1. 將 GitHub repository 匯入 Zeabur
2. 服務類型選擇 `Next.js` 或讓 Zeabur 自動偵測
3. Root Directory 指向：

```text
lite-ynab
```

4. 在 Zeabur 專案設定加入環境變數：

```env
NEXT_PUBLIC_SUPABASE_URL=你的正式 Supabase URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=你的正式 Supabase anon key
SUPABASE_SERVICE_ROLE_KEY=你的 Supabase service role key（只放伺服器端）
CRON_SECRET=***
NOTION_API_KEY=***
NOTION_MONTHLY_REPORT_DATABASE_ID=3646f483-1a61-8191-8280-c2ab8ca8fa0c
TELEGRAM_BOT_TOKEN=***
TELEGRAM_CHAT_ID=***
HERMES_WEBHOOK_SECRET=***
GOOGLE_SHEET_ID=1bnq9psR6yWNvZv97n1t5zyZkqTf2PMNH8tLwnfoZm28
GOOGLE_SERVICE_ACCOUNT_EMAIL=***
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n"
# 選用
LITEYNAB_USER_ID=
```

5. 觸發第一次部署

> **重要**：必須在 repo 根目錄放置自訂 `Dockerfile`，不要依賴 Zeabur 自動產生的 Dockerfile（詳見第八節踩坑紀錄）。

如果 Zeabur 有要求額外設定：
- Build Command：通常使用預設值即可，或填 `npm run build`
- Start Command：通常使用預設值即可，或填 `npm run start`

## 五、上線後驗證

部署成功後，請依序檢查：

### 帳號與登入

- 可以開啟首頁
- 可以註冊
- 可以登入
- 可以登出

### 主流程

- 主控臺 `/`
- 快速記帳 `/quick-entry`
- 預算分配 `/budget-allocation`
- 預算使用 `/budget-usage`
- 全部交易 `/transactions`
- 報表 `/reports`

### 預算功能

- 本月收入可儲存
- 預算分配頁可修改本月預算
- 固定預算可修改
- 若已設定外部排程，可用以下方式測試月初固定預算重設 endpoint：

```bash
curl -s -X POST "https://ynab.hoochuu.com.tw/api/cron/monthly-budget-reset?monthId=2026-05" \
  -H "Authorization: Bearer ***"
```

回傳應包含 `ok: true` 與 `changedBudgets` / `trackedAutoCategories`。正式排程建議設定為每月 1 號 00:01（台北時間）呼叫同一 endpoint。
- 複製上月預算可執行
- 批次套用固定預算可執行
- 大項 / 小項設定可操作

### 交易功能

- 可新增交易
- 可編輯交易
- 可刪除交易
- 可篩選
- 可匯出 CSV

### 報表功能

- 可載入報表頁
- 圖表與數字正常顯示
- 預算使用頁儀表板正常顯示
- 若已設定 Notion / Telegram env，可用以下方式測試月報 endpoint：

```bash
curl -s -X POST "https://ynab.hoochuu.com.tw/api/cron/monthly-expense-report?monthId=2026-04" \
  -H "Authorization: Bearer ***"
```

回傳應包含 `ok: true`、`notionPageId`，且 Telegram 會收到摘要。正式排程設定為每月 1 號 00:10（Asia/Taipei），用來分析上個月。

若已設定 Google Sheets service account env，先用 dry run 預覽同步內容：

```bash
curl -s -X POST "https://ynab.hoochuu.com.tw/api/cron/monthly-expense-report/sheets?monthId=2026-04&dryRun=1&includeTables=1" \
  -H "Authorization: Bearer ***"
```

確認 rows 後，再正式寫入 Google Sheet：

```bash
curl -s -X POST "https://ynab.hoochuu.com.tw/api/cron/monthly-expense-report/sheets?monthId=2026-04" \
  -H "Authorization: Bearer ***"
```

回傳應包含 `ok: true`、`spreadsheetId` 與各 tab 寫入 row count。正式同步排程建議設定為每月 1 號 00:20（Asia/Taipei），排在 Notion/Telegram 月報之後。

### 每日交易備份啟用與恢復

本功能對應 Issue #35，使用獨立 Sheet「Lite YNAB 交易備份」，不使用月報 `GOOGLE_SHEET_ID`。Repository PR 的測試只使用 synthetic fixtures，不會讀取或寫入正式財務資料。

正式 activation 需要 Matt 另行核准精確範圍，至少包含目標 service/environment、目的 Sheet、所需 env 名稱、唯一 scheduler、dry run、第一次回填、失敗處置及 rollback。取得授權之前維持未啟用；不要因 code merge 自動執行下列 production 步驟。

1. 唯讀核對目標 Sheet、服務帳號既有 Editor 授權、`CRON_SECRET`、`LITEYNAB_USER_ID`、`GOOGLE_TRANSACTION_BACKUP_SHEET_ID` 等變數名稱，禁止輸出值。目的 Sheet 必須與兩個月報 env alias 都不同。
2. 確認兩個分頁已存在且第一列分別符合程式碼的 `TRANSACTION_CURRENT_HEADERS` / `TRANSACTION_HISTORY_HEADERS`。不得在既有 History 插列、排序、編輯、清空或重建；事件的追加順序是 retry 還原基準。History 不是任意可編輯的工作表。
3. Read back 唯一 scheduler：每日 03:30 Asia/Taipei（UTC 19:30）、max concurrency = 1、單次 timeout、序列 retry 規則、失敗監控及人工補跑程序。沒有核實其中任何一項時不可啟用。不得同時有 cron、worker 與人工觸發。成功靜默，失敗保留 HTTP status、時間與 scheduler job/run ID，不保留原始交易或 token。
4. 所有重試必須等上一個服務端執行結束；scheduler timeout 或失去 response 不代表服務端已停止。遇到不確定完成狀態，暫停新觸發並先 read back/reconcile，確認沒有 in-flight run 才能序列重試。不得自動取消舊 request 後立刻在另一 instance 重跑；部署/重啟也需先讓 scheduler 排空。
5. 依授權先呼叫 `POST /api/cron/daily-transaction-backup?dryRun=1`，確認只回傳 `currentRows`、`events`、`rowHashes`。dry run 仍會讀取 production 財務資料，必須包含在 activation scope 中；此步驟不會寫入 Google Sheets。
6. 在同一序列執行首次正式 backfill，再核對 row counts、event types、row hashes 及可判讀的 UTC/Asia-Taipei 時間。此後才啟用排程。大型資料集的執行時間與 Sheet 容量應在核准的 dry run/readback 中確認。

正式 scheduler 是 `.github/workflows/daily-transaction-backup.yml`，只接受 GitHub `schedule` 事件：每日 03:30、`timezone: Asia/Taipei`。固定 concurrency group 搭配 `cancel-in-progress: false` 與 `queue: max`，確保最多只有一個 workflow run 執行，且新的 run 只會排隊、不會取消或取代舊 request。job timeout 為 15 分鐘，HTTP request timeout 為 10 分鐘；timeout、連線中斷與任何非 200 response 都不會自動重試。排程時區與 concurrency 行為以 GitHub 官方 [schedule syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule) 及 [concurrency syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency) 為準。

排程預設關閉。完成 production dry run 與首次 backfill 後，才在 GitHub repository 設定 secret `DAILY_TRANSACTION_BACKUP_CRON_SECRET` 與 variable `DAILY_TRANSACTION_BACKUP_ENABLED=true`；secret 值需與 Zeabur `CRON_SECRET` 相同，只能核對名稱，不得輸出值。不得另外建立 Zeabur cron、worker、其他 workflow 或外部排程。

每次正式呼叫前，runner 會完整分頁讀回同 workflow 的既有 runs/jobs，略過 variable 關閉時產生的 skipped run，並要求最近一次實質執行已 `completed/success`。若先前 run 失敗、取消、逾時、仍在執行或無法判讀，後續每日 run 都會在呼叫 endpoint 前失敗，避免不確定狀態下再次寫入。處理方式如下：

1. 先確認 Zeabur 沒有仍在執行的舊 request，讀回 `Transactions Current` / `Transaction History` 並依 row count、event type、row hash 對帳。
2. 完成對帳後，確認最新失敗的 scheduled run 仍對應目前 `main`，把 repository variable `DAILY_TRANSACTION_BACKUP_RECONCILED_RUN_ATTEMPT` 暫時設成 `<run ID>:<下一個 attempt>`（例如第一次重跑 run 123 時設成 `123:2`），再對該 run 使用 **Re-run failed jobs**。runner 只接受目前最高 run number、目前 `main` SHA 與完全相符的一次性 attempt；舊 run、舊 SHA 或相同 acknowledgement 的下一次重播都會拒絕。workflow 仍使用同一 concurrency group，所以不會與既有 run 重疊。
3. 人工 re-run 成功後，清空 `DAILY_TRANSACTION_BACKUP_RECONCILED_RUN_ATTEMPT`。下一次每日排程才會恢復。不要新增 `workflow_dispatch`，也不要用另一個工具直接呼叫 endpoint。

2026-12-06 起的三項補強（起因：12/2 GitHub 執行清單延遲，一次誤判連鎖擋掉四天備份）：

- **暫時性讀取失敗會重讀**：GitHub 清單還沒出現當次執行、GitHub API 連線失敗或回 5xx 時，runner 每 15 秒重讀一次，最多 4 次。這些都只是讀取，不會啟動或重複備份。
- **沒呼叫到 endpoint 的失敗不再卡住後續排程**：workflow 拆成「Verify scheduler gate」與「Back up production transactions」兩步。前一次執行如果停在 gate（備份那一步是 skipped），代表 endpoint 從未被呼叫，下一次排程會略過它繼續往前找；備份那一步本身失敗、被取消或讀不到步驟時，仍然照舊停下來等人工對帳。`Back up production transactions` 這個步驟名稱被 runner 用來判讀，不要改名。
- **失敗通知**：最後一步「Report daily health」不論成敗都會呼叫 `POST /api/cron/health-alert?backup=<job 狀態>`（Bearer `CRON_SECRET`）。正式站會一併檢查前一天的刷卡通知收信批次，有問題就用既有的 `TELEGRAM_BOT_TOKEN`／`TELEGRAM_CHAT_ID` 發 Telegram；沒問題不發。這一步設了 `continue-on-error`，通知失敗不會讓備份 job 變成失敗。

GitHub Actions 成功時只保留交易筆數與事件計數；失敗時只保留 HTTP status、UTC 時間、GitHub run ID / attempt 與安全的 gate 原因，不輸出 response body、交易內容或 token。此 repository 是 public；依 GitHub 官方 [scheduled workflow 說明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)，GitHub 可能在 60 天無 repository activity 後自動停用 scheduled workflows，因此失敗監控也要包含 workflow `state=active` 與最近一次預期排程是否出現。若排程被停用，先完成相同 readback/reconcile，再重新啟用並人工 re-run，不能另建第二個 scheduler。

端點會先驗證 secret 與 tenant，再取得 process-local single-flight，持有至讀取、寫入或錯誤處理完成。重疊回 `409`，所有 provider 失敗回 `500 / ok:false`，錯誤內容不包含 provider 原始 payload。單一 instance 的 guard 無法阻止另一 instance，亦不跨 restart；Redis、DB lock migration、多 scheduler 與 HA 都是 v1 non-goal。

寫入順序固定為 History header（需要時）→ History append → Current update → Current tail clear。若 History 已成功而 Current 失敗，下次重試先重播 History，以最後事件狀態和 Supabase 比較；相同狀態不追加，來源已再變動則追加下一個 transition。event ID 包含前一事件，因此 A→B→A→B 不會漏掉第二次 B。`deduped` 表示已記錄於 History、但 Current 尚未反映且本次來源仍相同的交易數。

恢復及失敗處置：

- 單次失敗：確認上一個 run 已結束，序列 retry；不清空 History。即使 append response 遺失，只要資料已可讀回，retry 會使用既有 journal。
- Current 舊尾列未清除：重試完成 Current 更新與尾端清除；相同 DELETE 不會再次追加。
- History 遺失、人工改動或 schema 不符：停止自動化，保存目的地副本後另行調查；不得以清空 History「修好」去重。
- 程式 rollback：在取得對應 production 授權後停用 scheduler，revert replacement PR；保留 Sheet 與 History。回復 Current 應由仍受 tenant 約束的程式重建，不能將 Sheet 回寫 Supabase。
- 錯誤 History 以另行核准的修正事件或人工標示前進處理，不可不可逆刪列。僅靠本備份不能自動還原交易以外的收入、預算、設定或逐筆事件稽核。

Google Sheets transport 的 RAW 行為依 [Google 官方 ValueInputOption](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueInputOption)，分頁採 [Supabase range 的含首尾區間](https://supabase.com/docs/reference/javascript/using-modifiers-range) 並核對 exact count；遇到比請求更低的 server row cap，會依實際回傳筆數繼續讀取所有四種資料表。

### Hermes 文字記帳 webhook

受保護 endpoint：`POST /api/hermes/transactions`

- Header：`Authorization: Bearer <HERMES_WEBHOOK_SECRET>`
- Body：

```json
{
  "text": "早餐 85 現金 蛋餅",
  "sourceId": "telegram:chat_id:message_id",
  "context": { "platform": "telegram", "chatId": "chat_id", "messageId": "message_id" }
}
```

成功時會新增 `transactions`：`source = 'hermes'`、`source_text` 保存原始文字、`source_id` 用於 dedupe、`metadata.hermes` 保存解析信心分數與來源 context。若未設定 `LITEYNAB_USER_ID`，request body 必須傳 `userId`。

## 六、目前不建議先做的事

在正式部署完成前，先不要急著做：

- Google Sheets 同步
- 其他外部 webhook 串接
- 太多額外整合

原因是：
- 先讓正式版主流程穩定
- 先確認正式 Supabase 沒問題
- 正式網址確定後，再接外部整合比較省工

## 七、部署後下一步建議

部署完成後，建議依序做：

1. 建立測試帳號，驗證登入後完整功能
2. 修部署後才會出現的環境差異
3. 同步 `package-lock.json`（本地執行 `npm install` 後推上 GitHub，讓 Dockerfile 可改回更穩定的 `npm ci`）
4. 設定自訪網域（選用）
5. Google Sheets 同步
6. 更多端對端測試

## 八、實際部署踩坑紀錄（2026-04-05）

以下是首次部署到 Zeabur 時遇到的問題與解法，留作日後參考。

### 問題 1：Zeabur 自動產生的 Dockerfile 使用 node:22，npm update 壞掉

Zeabur 自動偵測 Next.js 專案後產生的 Dockerfile 包含 `RUN npm update -g npm`，在 node:22 環境下觸發 `MODULE_NOT_FOUND: Cannot find module 'promise-retry'` 錯誤。

嘗試過的方法：
- 設定 `ZBPACK_NODE_VERSION=20` 環境變數 → 無效
- 在 Zeabur Settings 填寫 Dockerfile override → 被忽略，仍使用 node:22

**解法**：在 GitHub repo 根目錄放置自訂 `Dockerfile`，Zeabur 會優先使用它。

### 問題 2：npm ci 因 lock 檔不同步而失敗

`npm ci` 要求 `package.json` 和 `package-lock.json` 完全同步，但實際有缺少 `@emnapi/runtime` 等套件。

**解法**：Dockerfile 中改用 `npm install` 取代 `npm ci`。

### 問題 3：COPY public 目錄不存在

Dockerfile 中 `COPY --from=builder /app/public ./public` 失敗，因為本專案沒有 `public` 資料夾。

**解法**：移除該行。

### 問題 4：NEXT_PUBLIC_ 環境變數需在建置階段注入

Next.js 的 `NEXT_PUBLIC_` 開頭變數會在 `npm run build` 時被嵌入前端程式碼，因此必須在 Docker 建置階段透過 `ARG` + `ENV` 傳入，不能只在執行階段設定。

Zeabur 會自動將環境變數作為 Docker build args 傳入，所䷥ Dockerfile 中需要：

```dockerfile
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
```

### 最終可用的 Dockerfile

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
EXPOSE 3000
CMD ["npm", "start"]
```
