# CONTEXT（對話交接）

更新日期：2026-12-07

這份文件給「接手的新對話」看：目前做到哪、接下來要做什麼、有哪些不能碰的東西。
專案現況與歷史以 `STATUS.md`、`DEPLOYMENT.md`、`CHANGELOG.md` 為準，這裡只寫那三份沒有的。

## 接下來要做的事（依順序）

1. **確認 12/7 17:00 那一輪刷卡收信是否成功**（追蹤議題 chahababa/lite-ynab#90）
   - 12/6 重新授權 Gmail 並更新 worker 的 `CTBC_GMAIL_REFRESH_TOKEN` 之後，還沒有實際跑過一輪排程。
   - 正式資料庫 `ctbc_worker_attempts` 最後一筆仍是 12/6 17:32（台北）的 `provider_failed`，那是換 token 之前。
   - 成功的話：在議題留言結果並關閉。失敗的話：先看 `error_code`，再查 Railway worker 的 log。
2. **第一次真實的「自動歸類」還沒被確認過**：規則 11/25 上線，至今沒有人核對過自動記的帳分類對不對。收信成功後，挑幾筆 `email_import` 的交易對一下規則。
3. **刷卡待確認裡有 2 筆待確認、3 筆衝突**（12/7 上午查的數字），要 Matt 本人看。
4. 每日健康通知（12/6 上線）：12/6 手動呼叫正式站時有發出一則 Telegram（12/5 收信失敗）。由排程自己觸發的那一則還沒人確認有收到。
5. 新的 Gmail 授權要過了 12/13 還正常，才算確認不會再七天失效。
6. 小事：
   - Zeabur 舊站原訂 2026-12-01 後收掉，還沒做。
   - 議題 chahababa/lite-ynab#57（十月的 CTBC 交接）內容已過時，可問 Matt 要不要關。
   - `STATUS.md` 後半段（「專案階段」以下）還寫著主控臺、預算使用頁，跟現在的頁面不一致；Migration 清單也只列到四月。

已確認的事（12/7）：commit 609cbeb 的 CI 通過；新的三步驟每日備份排程在 12/7 03:30 第一次實跑成功。

## 下一個要開發的功能（Matt 12/6～12/7 提出，尚未動工）

Matt 的原話重點：調整預算的介面要比較方便；房租、訂閱這類固定費用不要再手填；常用的項目擺前面「因為那才是重要的」。

1. **固定費用自動記帳**（12/7 Matt 改變做法：不做設定頁與排程，改由他自己的 AI agent（常用 Grok bot）透過 MCP 入口 `/api/mcp` 記帳，見 `docs/agent-mcp.md`。程式已上線，但要等 Matt 在 Railway 的 `lite-ynab` 服務設好 `AGENT_MCP_SECRET` 才會啟用；啟用後還沒用真實資料驗證過。以下是原本的需求，留作參考）
   - 可設定：金額、每月幾號、分類、付款方式；金額要能隨時調整（Matt 明確要求）。
   - 房租：玉山銀行個人帳戶轉帳，每月金額一樣，每月 10 號前付。預設每月 10 號自動入帳。
   - 金額會變動的費用先進待確認、不直接入帳（這是 Claude 替 Matt 選的預設，Matt 沒反對）。
   - 現有欄位 `categories.is_auto`／`auto_amount` 是「固定預算金額」，不是自動記帳，別混用。
2. （12/7 已上線）**預算分配頁每個項目加一條可以拉的 bar**，保留數字輸入（`src/app/budget-allocation/`，`components/BudgetCategoryRow.tsx`、`hooks/useBudgetAutosave.ts`）。
3. （12/7 已上線，只做在預算分配頁）**常用的項目排前面**：依最近三個月使用次數自動排序；半年沒用的收進預設收合的「很少用」區塊。
4. **訂閱辨識**：從已收進來的刷卡紀錄找出每月重複扣款，提示設成自動歸類。不另外讀訂閱收據信或玉山轉帳通知信（Claude 的建議，Matt 沒反對）。
5. **分類整理**：列成清單讓 Matt 逐項決定，同意才改正式資料。

還在等 Matt 回答：
- 房租每月多少？
- 房租最後一筆是 2026-05-10，6～12 月七個月沒記，要不要補記？
- 18 個沒在用的項目要「收起來但保留」（Claude 建議）還是刪掉？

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
