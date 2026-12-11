# STATUS

更新日期：2026-12-11

## 最新變更（2026-12-07 ～ 2026-12-11）

- 固定費用自動記帳（12/8 上線）：12/10 排程第一次到期，自動記了房租 $35,000 與投資存款 $100,000
- 大項可標成「不算進個人統計」（好初公司帳、投資、老婆附卡）；預算頁上方改成四格
- 報表頁改成先給結論再看細項；底部導覽列改成五格
- 給外部 AI agent 的 MCP 入口啟用，可記帳、調整分類、設定固定費用
- 預算分配頁加拉桿、常用項目排前面、半年沒用的收進「很少用」
- 細節見 `CHANGELOG.md`

## 前次變更（2026-11-19 ～ 2026-12-06）

- 記帳流程改版（2026-11-23 ～ 11-25）：新增「本月」頁取代主控臺與預算使用；底部導覽改為「本月／刷卡／記一筆／交易／設定」；記一筆的分類格顯示剩餘額度並用整格顏色區分大項
- 中信刷卡通知收件匣於 2026-11-24 正式啟用（Railway 第二個服務 `lite-ynab-ctbc-worker`，每天 17:00 後收信）；刷卡待確認畫面簡化、放進底部導覽、新增自動歸類規則（migration `20261125060000_ctbc_auto_rules.sql`）
- 預算：依近三個月實際花費建議預算（取中位數）、關閉結轉後記帳頁顯示「今天還能花多少」、預算分配頁可直接新增大項與小項
- 公開的隱私權政策頁 `/privacy`；個人儀表板用的唯讀財務摘要窗口 `GET /api/dashboard/summary`
- 修補 npm audit 的 critical／high 弱點（24 → 0）
- 2026-12-03 起改動直接推 `main`，不再走分支與 PR

## 維運事件（2026-12-06 處理）

- **每日備份連續失敗（12/2 ～ 12/5）**：12/2 排程器讀 GitHub 執行紀錄時，當次執行沒排在清單第一筆（GitHub 端清單延遲），安全檢查喊停；之後三天因「上一次沒成功」連鎖被擋。四次都在呼叫正式站之前就停了，沒有寫到一半的備份。12/6 依 `DEPLOYMENT.md` 的人工重跑流程補跑成功（補進 13 筆），一次性變數已清除
- **刷卡通知收信失敗（12/1 ～ 12/6）**：Gmail 授權失效（Google 回 `invalid_grant`）。舊授權是 11/24 取得、七天後失效，推測是在 OAuth 應用程式仍為「測試中」時發出的；12/6 確認應用程式已是正式版後重新授權並更新 worker 的 `CTBC_GMAIL_REFRESH_TOKEN`，新授權向 Google 測試通過；實際收信待 12/7 那一輪驗證
- **補收**：11/30 ～ 12/3 的 20 筆刷卡已超出收信的回看範圍，12/6 以一次性作業對 12/1、12/4 兩個收信日重跑既有的讀信與寫入流程補進「刷卡待確認」（過程中暫時放寬這兩批的截止時間、嘗試次數與失敗數，完成後截止時間已還原）
- **預防再發生（12/6 上線）**：備份排程器加上暫時性失敗重讀與自我恢復；新增每日健康通知，備份失敗或前一天刷卡收信失敗時發 Telegram（細節見 `DEPLOYMENT.md`）
- 追蹤議題：chahababa/lite-ynab#90

## 更早（2026-10-23 ～ 2026-11-12）

- 正式部署自 Zeabur 搬到 Railway，正式網址改為 https://ynab.hoochuu.com.tw/ （舊網址 lite-ynab.zeabur.app 並行至 2026-12-01）；步驟與變數名稱清單見 `docs/railway-migration-20261023.md`
- 每日備份排程器的正式端點守衛改為 ynab.hoochuu.com.tw
- 加網站圖示（favicon／apple-touch）
- 固定打包字型，修復正式建置與 CI（2026-11-12）
- 開發環境注意：Supabase 的 legacy anon key 已停用，本機 `.env.local` 的 `NEXT_PUBLIC_SUPABASE_ANON_KEY` 要改填 `sb_publishable_` 開頭的 publishable key

## 資料庫環境現況（2026-11-19 盤點）

- 正式：Supabase 專案「Lite YNAB」。2026-11-19 當時已套用 18 個 migration（現況見文末清單）；repo 內的 `20260917040000_tenant_scoped_monthly_budget_reset.sql` 是 repository-only，**刻意未套用**，程式也仍呼叫舊版 `reset_monthly_auto_budgets(text)`，兩邊一致
- 測試：Supabase 專案「lite-ynab-staging」。2026-11-19 補套 3 個 migration（月初始化收入帶入、引用歸屬檢查、交易來源唯一性），目前與正式的差異只剩 CTBC 相關的 migration 未套
- 2026-12-08：`20261208010000_recurring_expenses.sql`（固定費用）、`20261208020000_category_group_exclude_from_stats.sql`（不算進個人統計）staging 與正式都已套用
- 本機開發預設連 staging，做法見 README「本機啟動」

## 更早（2026-10-08）：CTBC 信用卡通知收件匣（當時預設關閉，已於 2026-11-24 啟用）

- 新增持久化 CTBC 審核收件匣與 Gmail worker（`src/lib/ctbcCollector.ts`、`src/lib/ctbcWorker.ts`、`npm run worker:ctbc`），說明見 `docs/ctbc-inbox-implementation.md`
- 全部由環境變數守門：`CTBC_INBOX_ENABLED`、`CTBC_COLLECTOR_ENABLED`、`CTBC_RETENTION_ENABLED` 未設為 `true` 時入口隱藏、API 回 404
- 對應 migration：`20261008002233_ctbc_inbox.sql`、`20261008013654_ctbc_worker_lifecycle.sql`（**已於 2026-10-08 套用正式資料庫**；功能旗標仍關閉，所以線上看不到入口。`docs/ctbc-inbox-implementation.md` 內「未套用正式環境」是合併前的舊敘述）
- 尚未啟用的原因：背景 Gmail 唯讀授權的來源、要綁定的卡片（正卡／附卡）與信箱來源驗證還沒確定
- 交易匯入改為重試安全（retry-safe），交易來源具唯一性約束

## 更早（2026-09-16 ～ 2026-09-17）

- 報表頁：支出圖表、月份比較、桌機版響應式版面
- 每日 Google Sheets 交易備份重建並啟用（序列重試安全、CI 守門）
- 安全基礎：service-role tenant scope fail-closed、每月預算重置依 tenant 範圍、試算表匯出儲存格消毒
- 新增文件：`docs/plans/2026-09-16-lite-ynab-safety-foundation-implementation-plan.md`、`docs/specs/lite-ynab-option-b-travel-domain-spec-v2026-09-16.md`
- 2026-07：快速記帳成為首頁、預算分配引導模式 wizard、底部導覽列、預算結轉、CTBC 通知 dry-run 解析器

## 專案階段

已正式上線、Matt 每天實際在用。

正式網址：https://ynab.hoochuu.com.tw/ （Railway）。舊網址 lite-ynab.zeabur.app 已不提供服務（2026-12-11 檢查回 502）；Zeabur 後台的舊專案是否刪除，要 Matt 登入確認。

## 目前頁面分工

底部導覽列固定五格：本月、預算、記一筆、交易、設定。刷卡待確認的筆數用紅點顯示在「本月」。

- `本月 /month`
  - 本月已花、剩餘可用、各分類使用狀況；上方有「看上個月的花費報告」入口
- `預算 /budget-allocation`
  - 上方四格（本月已分配、剩餘可分配、建議分配、上個月花了）；每個小項有拉桿與數字框；常用的排前面、半年沒用的收進「很少用」
  - 大項齒輪選單：改名、刪除、新增小項、「不算進個人統計」開關
  - 引導模式在 `/budget-allocation/wizard`
- `記一筆 /quick-entry`
  - 極速輸入；分類格顯示剩餘額度；「其他分類」裡半年沒用的收進「很少用」
- `交易 /transactions`
  - 查帳、篩選、編修、匯出 CSV
- `報表 /reports`
  - 預設看上個月；先給大數字與白話結論，再看大筆支出、與前月比較、圓餅圖、近六個月趨勢、各項目花費對預算
- `設定 /settings`
  - `刷卡待確認 /settings/email-import`：中信刷卡通知收進來後在這裡確認歸類
  - `自動歸類規則 /settings/auto-rules`
  - `固定費用 /settings/recurring-expenses`：房租這類每月固定的費用，到期自動記帳
  - `YNAB 匯入 /settings/ynab-import`
- `隱私權政策 /privacy`（公開）

## 背景排程與對外窗口

- 刷卡通知收信：Railway 服務 `lite-ynab-ctbc-worker`，每天 17:00（台北）後讀 Gmail
- 每日交易備份到 Google Sheets：GitHub workflow `daily-transaction-backup.yml`，每天約 03:30；跑完會呼叫 `/api/cron/health-alert`，備份失敗或前一天刷卡收信失敗才發 Telegram，沒問題不發
- 固定費用自動記帳：GitHub workflow `recurring-expenses.yml`，每天約 08:00，呼叫 `/api/cron/recurring-expenses`
- 給外部 AI agent 的 MCP 入口 `POST /api/mcp`（`AGENT_MCP_SECRET`），說明見 `docs/agent-mcp.md`
- 個人儀表板用的唯讀摘要 `GET /api/dashboard/summary`（`DASHBOARD_READ_SECRET`）

## 測試

- 2026-12-11 本機實測：`npm run test` 64 個測試檔、658 個測試通過（另 1 個 skipped）；`npm run typecheck` 通過；`npm run lint` 0 個錯誤
- 推上 `main` 後 GitHub CI 會再跑一次，通過才算數

## 還沒做／想做的

待辦與等 Matt 決定的事以 `CONTEXT.md` 為準，這裡只列方向：

- 預算偏低：12 月預算約 $92,800，近三個月實際月平均約 $148,000
- 報表頁：沒設預算的項目會被算成「超支」，還沒決定要不要改
- 分類重疊整理（列清單給 Matt 逐項決定）
- 端對端測試

## 目前重要規則

- 使用者可見文字一律繁體中文、台灣用語
- 純數字輸入框一律置中；文字輸入框文字不要緊貼左框
- 大項分類標籤必須有固定色系
- 改畫面呈現之前先畫示意圖給 Matt 看
- 其餘見 `AGENTS.md`

## Migration 清單

正式資料庫已套用 21 個（2026-12-11 核對）。staging 沒有三個 CTBC 的 migration。

- `202604020001_init_lite_ynab.sql`
- `202604030001_fix_default_category_labels.sql`
- `202604030002_fix_auth_function_user_id.sql`
- `202604030003_translate_default_categories_to_zh_hant.sql`
- `202604030004_add_budget_planning_groups_and_payment_methods.sql`
- `202604030005_stop_recreating_deleted_default_categories.sql`
- `202604110001_merge_duplicate_english_categories.sql`
- `202605180001_monthly_auto_budget_reset.sql`
- `202605180002_add_transaction_source_fields.sql`
- `202605210001_merge_duplicate_rent_category_helpers.sql`
- `202605210002_fix_duplicate_rent_category_helper_array_concat.sql`
- `202605210003_fix_duplicate_rent_helper_conflict_target.sql`
- `202605210004_fix_duplicate_rent_preview_notes_array.sql`
- `202607030001_month_init_income_carry_no_backfill.sql`
- `20260703120000_enforce_reference_ownership.sql`
- `20260917040000_tenant_scoped_monthly_budget_reset.sql`（**只放在 repo，刻意不套用到任何遠端資料庫**）
- `20260917050000_transaction_source_idempotency.sql`
- `20261008002233_ctbc_inbox.sql`
- `20261008013654_ctbc_worker_lifecycle.sql`
- `20261125060000_ctbc_auto_rules.sql`
- `20261208010000_recurring_expenses.sql`
- `20261208020000_category_group_exclude_from_stats.sql`
