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
4. 每日健康通知（12/6 上線）還沒被真實失敗觸發過，「失敗時真的會發 Telegram」未驗證。
5. 小事：
   - Zeabur 舊站原訂 2026-12-01 後收掉，還沒做。
   - 議題 chahababa/lite-ynab#57（十月的 CTBC 交接）內容已過時，可問 Matt 要不要關。
   - `STATUS.md` 後半段（「專案階段」以下）還寫著主控臺、預算使用頁，跟現在的頁面不一致；Migration 清單也只列到四月。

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
