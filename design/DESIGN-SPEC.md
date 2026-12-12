# UI 設計規範｜個人儀表板骨架 ＋ 配色 A「海軍藍＋向日葵黃」

> v3.0（2026-12-12 Matt 選定）。取代 v2.0 的 Material 3 Light & Bright。
> 版面骨架（版面結構、導覽列、卡片、按鈕、字型、間距）請看 `design/SKELETON-STYLE.md`；這份只記 lite-ynab 自己的配色與規則。
> 三組候選配色的預覽：`design/previews/palette-options.png`。

## 一、風格定調

- 暖米色的底、近白的卡片、深海軍藍的字；主角是向日葵黃。
- 卡片大圓角＋細邊＋淡陰影；按鈕是「硬邊立體」（深藍邊框＋實心底邊，按下去壓平）。
- 大標與大數字用粗黑的 Archivo，其餘用 Sora＋思源黑體。

## 二、顏色（值都在 `tailwind.config.ts`）

| 名稱 | 色碼 | 用在哪裡 |
|---|---|---|
| `page`（＝`background`） | #f6efe0 | 整頁背景 |
| `card`（＝`surface`） | #fffdf8 | 卡片、導覽列、輸入框 |
| `ink`（＝`on-surface`） | #14213d | 主要文字、按鈕邊框與底邊、深色按鈕 |
| `ink-soft`（＝`on-surface-variant`） | #4f5a73 | 次要文字 |
| `ink-faint` | #6f7890 | placeholder、箭頭 |
| `line`（＝`outline`） | #e6dcc6 | 卡片細邊、分隔線 |
| `accent`／`accent-hover`／`accent-on` | #ffc933／#f5bb14／#14213d | 主要按鈕、導覽列目前所在頁、「記一筆」 |
| `primary` | #2f55c9 | 文字連結、選取中的邊框、一般進度條（可以放在白底上的互動色；**不是**主要按鈕的底） |
| `primary-container` | #dfe5f3 | 選取中的淺色底 |
| `neutral-soft`／`neutral-icon` | #efe6d2／#8b93a8 | 滑過的底、進度條底槽／深色按鈕的底邊 |

金額的語意色：

| 意思 | 字與線條 | 淺色底 | 大色塊 |
|---|---|---|---|
| 收入 | `money-income` #0f7a5a | `money-income-container` #d9f5ea | `tone-income-block` #8fe0c2 |
| 支出、超支 | `money-expense` #c93421 | `money-expense-container` #ffe3dd | `tone-expense-block` #ff9a8a |
| 剩餘 | `money-remain` #2f55c9 | `money-remain-container` #dfe5f3 | `tone-remain-block` #14213d（上面的字 `tone-remain-on` #ffc933） |
| 快滿、提醒 | `money-warn` #a85a00 | `money-warn-container` #ffe6c7 | — |

大項分類的固定顏色（`cat-*`，新建的大項自動分配）：food #d9620b、transport #2f55c9、shop #7b3fc4、home #0f7a5a、health #c92a6b、fun #0b7c8a。

舊的 Material 3 名稱（`primary`、`surface`、`on-surface`、`outline`…）在元件裡大量使用，所以名稱沿用、只換值；新寫的元件優先用骨架的名稱（`page`、`card`、`ink`、`line`、`accent`）。

## 三、字型

- 內文與一般數字：Sora＋Noto Sans TC（`font-sans`；舊的 `font-mono` 也對到同一套，靠 `tabular-nums` 對齊）。
- 大標與大數字：Archivo 800（`font-num`）。`text-title-lg`、`text-headline-*`、`text-display-sm`、`text-num-*` 會自動套用。
- 字型檔由 `@fontsource` 套件提供，建置時不連 Google。

## 四、圓角與陰影

- 外層卡片 `rounded-tile` 24px → 卡片裡的方塊 `rounded-inner`（＝`rounded-md`）16px → 按鈕、輸入框、標籤 `rounded-badge`（＝`rounded-xs`、`rounded-sm`）12px。
- 卡片：`border border-outline bg-surface shadow-card`。
- 進度條、小圓點、導覽列膠囊才用 `rounded-full`。

## 五、按鈕

| 種類 | 寫法 |
|---|---|
| 主要 | `btn-pop bg-accent text-accent-on hover:bg-accent-hover`（或 `<Button variant="filled">`） |
| 次要 | `btn-pop bg-card text-ink hover:bg-neutral-soft active:bg-line`（`variant="outlined"`） |
| 深色 | `btn-pop-dark bg-ink text-card`（`variant="tonal"`） |
| 文字 | `text-primary hover:bg-primary/5`（`variant="text"`） |

一個畫面只放一顆主要按鈕。

## 六、開發規則（沿用）

1. 顏色一律用語意化名稱，不在元件裡寫死色碼。
2. 純數字輸入框置中；文字輸入框靠左並留內距。
3. 大項分類標籤要有固定、可分辨的顏色。
4. 滑過、按下、停用、鍵盤焦點四種狀態都要有。
5. 不用漸層、內陰影、浮雕；不用 emoji 當圖示。
6. 同一頁裡相同功能的卡片、按鈕、輸入框用同一套外觀。

## 七、變更記錄

- v3.0（2026-12-12）— 套用個人儀表板的骨架，配色 A「海軍藍＋向日葵黃」
- v2.0（2026-05）— Material 3 淺色明亮（已淘汰）
- v1.0 — Winamp 金屬鍍鉻擬物化（已淘汰）
