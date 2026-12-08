# CONTEXT（對話交接）

更新日期：2026-12-08

這份文件給「接手的新對話」看：目前做到哪、接下來要做什麼、有哪些不能碰的東西。
專案現況與歷史以 `STATUS.md`、`DEPLOYMENT.md`、`CHANGELOG.md` 為準，這裡只寫那三份沒有的。

## 接下來要做的事（依順序）

1. **刷卡待確認裡有 1 筆待確認、3 筆衝突**（12/8 13:30 查的數字），要 Matt 本人看。
   - 待確認：12/1 LINE Pay $756。衝突：11/30 $426、12/2 $18,386、12/3 $3,671。
   - 12/4 全家 $138 被標成「已記過」但帶著「金額不一致」提示，請 Matt 看一眼帳本裡那筆的金額。
2. 每日健康通知（12/6 上線）：12/6 手動呼叫正式站時有發出一則 Telegram（12/5 收信失敗）。由排程自己觸發的那一則還沒人確認有收到。
3. 新的 Gmail 授權要過了 12/13 還正常，才算確認不會再七天失效。
4. 小事：
   - Zeabur 舊站原訂 2026-12-01 後收掉，還沒做。
   - 議題 chahababa/lite-ynab#57（十月的 CTBC 交接）內容已過時，可問 Matt 要不要關。
   - `STATUS.md` 後半段（「專案階段」以下）還寫著主控臺、預算使用頁，跟現在的頁面不一致；Migration 清單也只列到四月。

已確認的事（12/7）：commit 609cbeb 的 CI 通過；新的三步驟每日備份排程在 12/7 03:30 第一次實跑成功。

已確認的事（12/8）：
- **12/7 那一輪刷卡收信成功**：17:01（台北）第一次嘗試就 `committed`，沒有錯誤代碼；讀到 22 筆、新增 12 筆（12/4～12/6 的刷卡）、衝突 0。議題 chahababa/lite-ynab#90 已於 12/7 關閉。
- **自動歸類核對過一次，都正確**：12/7 那輪的 2 筆 55688 依規則算工作、不記帳；其餘 10 筆帳本裡已有，標成「已記過」，沒有重複記帳，也沒有新的 `email_import`。12/6 補收那批在 12/7 07:46 記進帳本的 6 筆（麥味登 ×2、優步、全家 → 個人-飲食；AMAZON PRIME、酷澎 WOW → 其他訂閱）分類都與 `ctbc_auto_rules` 一致。規則比對會把全形字轉成半形（`src/lib/ctbcAutoRules.ts`），所以「酷澎ＷＯＷ」對得到「酷澎WOW」。

## 下一個要開發的功能（Matt 12/6～12/7 提出，尚未動工）

Matt 的原話重點：調整預算的介面要比較方便；房租、訂閱這類固定費用不要再手填；常用的項目擺前面「因為那才是重要的」。

1. （12/8 已上線）**固定費用自動記帳**：設定頁 `/settings/recurring-expenses`（設定 → 固定費用）＋每天 08:00 的 GitHub 排程 `recurring-expenses.yml` 呼叫 `/api/cron/recurring-expenses`；agent 可以透過 MCP 的 `list_fixed_expenses`／`save_fixed_expense` 查與改。說明見 README「固定費用自動記帳」與 `docs/agent-mcp.md`。
   - Matt 12/8 明確同意 migration；`20261208010000_recurring_expenses.sql` 已套 staging 與正式。
   - 正式資料（Matt 12/8 同意）：建了一條「房租」$35,000／每月 10 號／固定的帳單花費-房租🏠／玉山個人帳戶／從 2026-12 開始；補記 2026-06 ～ 11 六筆房租（`source = recurring`、`metadata.recurring.backfill = "2026-12-08"`）。12 月那筆等 12/10 排程自己記。
   - **還沒驗證**：排程第一次自己跑（12/9 08:00）有沒有成功；12/10 有沒有自動記房租並收到 Telegram。設定頁在本機只看過未登入的版面，登入後的實際操作還沒有人試過。
   - 投資存款每月 $100,000：Matt 給了金額，但還沒說每月幾號、從哪個帳戶、記到哪個分類（今年沒有任何「投資」大項的存款紀錄可參考），所以還沒建，等他回答或自己在頁面上加。
   - MCP 入口已啟用（2026-12-08）：Matt 要求代為操作，由 Claude 用 Railway CLI 在本機產生隨機金鑰直接存進 `lite-ynab` 服務的 `AGENT_MCP_SECRET`，金鑰沒有顯示在對話或寫進任何檔案。已用正式資料驗證只讀工具（`tools/list`、`list_fixed_expenses`、`get_month_summary`）都正常，沒帶金鑰回 401；會寫入的工具還沒在正式站試過。Grok bot（小助理 Bibo）12/8 已用金鑰連上；它無法把金鑰存成「正式連接器」，建議加 OAuth，Matt 決定先不做（只有一個 agent 在用）。
   - 12/8 加了調整分類的 MCP 工具（`add_category`、`update_category`、`rename_group`、`delete_category`、`delete_group`）：Matt 要 agent 能新增大項、把小項搬到別的大項。刪除刻意只限沒用過的小項與空的大項（刪分類會連帶刪交易）。12/8 下午 Grok bot 已在正式站實際用過：新增大項「好初公司帳」「訂閱」、把既有的訂閱類小項搬過去、新增小項、記了 6 筆補記交易，資料庫核對結果都正確（8 個大項、47 個小項）。
   - 現有欄位 `categories.is_auto`／`auto_amount` 是「固定預算金額」，不是自動記帳，別混用。
2. （12/7 已上線）**預算分配頁每個項目加一條可以拉的 bar**，保留數字輸入（`src/app/budget-allocation/`，`components/BudgetCategoryRow.tsx`、`hooks/useBudgetAutosave.ts`）。
3. （12/7 已上線，只做在預算分配頁）**常用的項目排前面**：依最近三個月使用次數自動排序；半年沒用的收進預設收合的「很少用」區塊。
4. **訂閱辨識**：從已收進來的刷卡紀錄找出每月重複扣款，提示設成自動歸類。不另外讀訂閱收據信或玉山轉帳通知信（Claude 的建議，Matt 沒反對）。
5. **分類整理**：列成清單讓 Matt 逐項決定，同意才改正式資料。

還在等 Matt 回答：
- 投資存款 $100,000 每月幾號、哪個帳戶、記到哪個分類？

Matt 12/8 決定：沒在用的項目「收起來保留」，不刪。做法是自動判斷（180 天沒記帳就收進「很少用」），預算分配頁與記一筆的「其他分類」選單都已上線；沒有改任何分類資料。

### 12/6 分類盤點結果（正式資料庫唯讀查詢，沒有改任何資料）

- 37 個項目、6 個大項（個人、家庭、其他、小目標、投資、固定的帳單花費）；其中 18 個超過半年沒用或從沒用過。
- 12 月預算合計約 $92,800；近三個月實際月平均約 $148,000（還沒含房租）。預算明顯低於實際的：個人-欲望、家庭-飲食、個人-健康、家庭-旅遊、Google One。
- 重疊的項目：瓦斯費／家庭-水電瓦斯能源；個人-保險／保險-全球人壽／Auto insurance；家庭-旅遊／旅遊基金／HafH（放在「投資」底下）；Gas油錢／個人-交通／汽車維修。
- 最常用的個人-飲食（90 天 157 筆）、家庭-飲食（72 筆）排序在後面。
- Gas油錢是快速項目但八個月沒用；個人-日常開銷（34 筆）、個人-欲望（28 筆）反而不是快速項目。
- 固定金額（`is_auto`／`auto_amount`）跟實際預算對不上；房租與訂閱反而沒設固定金額。

## 2026-12-06 在正式環境做過的事

- 人工重跑每日備份（補進 13 筆），一次性變數已清掉。
- Gmail 重新授權，更新 Railway `lite-ynab-ctbc-worker` 的 `CTBC_GMAIL_REFRESH_TOKEN`。提醒過 Matt 把新值更新到 Notion「API 金鑰管理」。
- 一次性補收 11/30～12/3 漏掉的刷卡共 20 筆到「刷卡待確認」（腳本沒進 repo）。過程中暫時改過 12/1、12/4 兩個批次的 `stops_at` 等欄位，已還原。
- Railway 指令工具已裝在這台電腦並登入。同帳號下還有其他專案的服務，只動 `lite-ynab` 與 `lite-ynab-ctbc-worker`。

## 2026-11-25 ～ 12-01 在正式資料庫做過的事（文件沒寫到的）

- **補記九、十月漏記的刷卡**：191 筆，`source = manual`、`metadata.backfill = "ctbc-reconcile-2026-09-10"`，支付方式都是中信華航卡。之後依 Matt 指示刪掉計程車 39 筆與 WeMo 1 筆（算工作）。
- **十一月預算已套用建議值**（總額 $99,500）；「個人-娛樂飲食」刻意沒動，維持 $5,000。
- **新增的小項**：`個人-交通🟩`（個人）、`其他訂閱`（固定的帳單花費）、`工作用`（其他，12/1 新增，預算 $0）。
- **自動歸類規則 12 條**（`ctbc_auto_rules`）：
  - 算工作、不記帳：55688、優步福爾摩沙、WeMo
  - 記到個人-飲食、單筆 $1,000 以內：全家便利商店、統一超商、優步（Uber Eats）、麥味登
  - 不限金額：NETFLIX、Spotify、HAFH、AMAZON PRIME、酷澎WOW
- Matt 還沒決定：計程車與 WeMo 要維持「算工作、不記帳」，還是改成自動記到「工作用」小項。

## Matt 決定過的原則

- 附卡不算、工作用的工具與支出不算進個人帳本（台電、資廚／iCHEF、104、GitHub、Supabase、Railway、Zeabur、Anthropic、ChatGPT、Grok、Heptabase、計程車、WeMo）。
- 不做預算結轉（`ROLLOVER_ENABLED = false`）。
- 信用卡帳單維持「每月手動下載 PDF 來對帳」，不做自動讀取：帳單密碼是身分證字號，不存、不經手。
- 麥當勞等沒有刷卡通知的消費，由 Matt 手記。

## 不能碰／要先問的

- 不要刪除或 prune 舊位置 `C:\Users\USER\OneDrive\桌面\Vibe Coding\YNAB\lite-ynab` 及旁邊的 `lite-ynab-*-20261008` worktree（舊 clone 的 `.git/ctbc-evidence/` 有私有驗證證據）。
- 不要把 `20260917040000_tenant_scoped_monthly_budget_reset.sql` 套到任何遠端資料庫。
- 動正式資料庫（migration、寫入、刪除）要先問 Matt；唯讀查詢可以直接做。會寫資料的測試只在 staging 做。
- 密碼登入、OAuth 同意、把金鑰貼進 Railway，都必須由 Matt 本人操作；金鑰檔內容不讀、不貼到對話。
- Gmail 只讀取，不修改、不標記、不寄信。

## 好用的參考

- 正式 Supabase 專案 id：`ihntzjkrkskztmbfovdt`；staging：`zzhlkilhelbmqleitusd`（沒有 `ctbc_*` 資料表）。
- Google Cloud 專案 `lite-ynab-ctbc`：OAuth 已於 2026-11-26 發布為正式版，授權不會再七天過期。重新授權用 `scripts/ctbc-gmail-auth.mjs`，OAuth 用戶端 JSON 與輸出檔在 repo 外的 `C:\Users\USER\VibeCoding\lite-ynab-notes\`。
- Notion「刷卡漏記核對（2026 年 9–10 月）」：https://app.notion.com/p/4236f4831a618113a724f8529ea1ee29 （222 筆都已歸類）。
- 八月還沒對過帳（9/1 的 $511 在 11509 那期帳單）。
- 本機小地雷：檔案是 CRLF；本機沒有 Docker／Supabase CLI；localhost 需要 Matt 登入才看得到真實頁面，預覽畫面要用假資料的暫時路由。
