# 版面骨架風格說明（可重複套用，配色留空）

> 來源：`personal-dashboard`（個人儀表板）v1.13 的版面，2026-12-12 整理。
> 這份只記「骨架」：版面結構、導覽列、卡片、按鈕、字型、間距、圓角、陰影。
> **配色不在這裡決定**——第二節只列出「需要哪些顏色的位置」，值留空，每個專案自己填。
> 套到別的專案時：照第二節把顏色填滿，其他章節原樣照做。

---

## 一、一句話描述

米白底上放白卡片；卡片大圓角、細邊、很淡的陰影。重點數字又粗又大。
按鈕是「硬邊立體」：深色邊框＋實心底邊，按下去整顆壓平。
最重要的資訊用整塊飽和色塊（摘要方塊）呈現，其他地方只用淺色底點綴。

---

## 二、顏色位置（值留空，由各專案填）

元件裡只准寫語意化名稱（例如 `bg-card`、`text-ink-soft`），不寫死色碼。

### 2-1 基本色

| 名稱 | 用在哪裡 | 值 |
|---|---|---|
| `page` | 整頁背景 | （待定） |
| `card` | 卡片、導覽列、輸入框的底 | （待定） |
| `ink` | 主要文字；按鈕的邊框與底邊；深色按鈕的底 | （待定） |
| `ink-soft` | 次要文字、說明 | （待定） |
| `ink-faint` | 更淡的字：placeholder、箭頭、已完成的項目 | （待定） |
| `line` | 卡片細邊、列與列之間的分隔線 | （待定） |
| `accent` | 主要按鈕、打勾的勾選框、導覽列目前所在頁的膠囊 | （待定） |
| `accent-hover` | 主要按鈕滑過 | （待定） |
| `accent-on` | 放在 accent 上面的字與圖示 | （待定） |
| `focus` | 鍵盤焦點框（要在白底上看得清楚，不一定跟 accent 同色） | （待定） |
| `link` | 文字連結 | （待定） |

### 2-2 色系（每個色系五個層次）

每個「色系」（tone）固定有五個層次，缺一不可：

| 層次 | 用在哪裡 |
|---|---|
| `block` | 大色塊的底（摘要方塊、區塊標題的實色圖示格） |
| `on` | 大色塊上面的字 |
| `soft` | 淺色底（小標籤、清單圖示格、提示條） |
| `ink` | 淺色底上面的字 |
| `icon` | 圖示、進度條、線條（要能直接放在白底上） |

一定要有的色系：

| 色系 | 用途 | block | on | soft | ink | icon |
|---|---|---|---|---|---|---|
| `neutral` | 沒有特別意義的灰階（骨架載入、一般圖示格、滑過的底） | | | | | |
| `danger` | 錯誤、讀不到、刪除 | | | | | |
| `success` | 成功、達標 | | | | | |

其餘色系由專案自己定義（儀表板是待辦／行事曆／健康／財務／家人；記帳會是收入／支出／剩餘／超支，加上大項分類色）。

### 2-3 對比要求（填色時要檢查）

- `ink` 對 `page`、`card`：至少 7:1。`ink-soft` 對 `card`：至少 4.5:1。
- 每個色系的 `on` 對 `block`、`ink` 對 `soft`：至少 4.5:1。
- `icon` 對 `card`：至少 3:1。
- `accent` 如果很淺（放在白底上看不清楚），焦點框 `focus` 就改用 `ink`。

---

## 三、字型

| 角色 | 字型 | 粗細 | 用在哪裡 |
|---|---|---|---|
| 內文 `font-sans` | Sora → Noto Sans TC → 微軟正黑體／蘋方 | 400／500／700 | 所有一般文字 |
| 數字與標題 `font-num` | Archivo → Noto Sans TC | 800 | 頁面大標、區塊標題、大數字、清單裡的時間與金額重點 |

- 數字一律加 `tabular-nums`（等寬數字，上下對齊）。
- 中文字型檔很大，不預先載入（`preload: false`），`display: swap`。
- 內文行高 1.6。

### 字級

| 用途 | 大小 | 其他 |
|---|---|---|
| 頁面大標（最上面那一行） | 24px（`text-2xl`） | `font-num` 800、`tracking-tight`、`leading-tight` |
| 頁面大標下面的小字 | 12px（`text-xs`） | `ink-soft` |
| 區塊標題 | 18px（`text-lg`） | `font-num` 800、`tracking-tight` |
| 摘要方塊的大數字 | 20px，≥640px 時 24px | `font-num` 800；9 個字以上照方塊寬度縮小（`clamp(0.75rem, 14.5cqw, 1.5rem)`） |
| 內文 | 16px（預設） | |
| 次要說明、按鈕文字、提示 | 14px（`text-sm`） | 這是最常用的一級 |
| 標籤、註解、導覽列電腦版以外的小字 | 12px（`text-xs`） | |
| 手機導覽列的字 | 11px | `leading-none` |

粗細只用三種：一般（400）、強調（700 `font-bold`，按鈕文字與目前所在頁）、數字標題（800）。
小標籤用 500（`font-medium`）。

---

## 四、圓角、陰影、邊

| 名稱 | 值 | 用在哪裡 |
|---|---|---|
| `rounded-tile` | 24px | 最外層的白卡片、摘要方塊 |
| `rounded-inner` | 16px | 卡片**裡面**的方塊（卡片中的色塊、子卡片）——比外層小一級，避免圓角套圓角 |
| `rounded-badge` | 12px | 按鈕、輸入框、圖示格、小標籤、提示條、清單列滑過的底 |
| `rounded-full` | 全圓 | 導覽列目前所在頁的膠囊、貼紙、進度條 |
| `rounded-md` | 6px | 勾選框 |

- 卡片陰影 `shadow-card`：`0 1px 0 rgb(ink / 0.04), 0 8px 24px -14px rgb(ink / 0.2)`（只有一點點浮起來）。
- 卡片的邊：`1px` 的 `line`。
- 除了卡片陰影與按鈕的實心底邊，不用其他陰影；不用漸層。

---

## 五、版面結構

### 5-1 整頁

```
main：置中，最寬 1024px（≥1024px 時 1152px）
  左右留白：16px（≥640px 時 24px）
  上方留白：20px
  下方留白：112px（讓出手機底部導覽列）；≥1024px 時 40px
  ≥1024px：左邊多讓 240px 給側邊導覽列
```

由上到下：**頂部列 →（提示／錯誤卡）→ 這一頁的內容 → 固定的導覽列**。

### 5-2 頂部列

- 左邊：大標（24px、800）＋下面一行 12px 小字。
- 右邊：一到兩顆 40×40 的圖示按鈕（見 7-4）。
- 沒有底色、沒有邊線，直接放在頁面底色上。

### 5-3 內容區

- 卡片與卡片之間：12px（`gap-3`）。區塊與頂部列之間：12～16px。
- 手機一欄；≥1024px 時兩欄（`lg:grid-cols-2 lg:items-start`），每欄裡面再直排。
- 摘要方塊的格線：手機 2 欄，≥640px 時 3 欄，間距 8px。

### 5-4 導覽列

**手機（<1024px）：固定在最底下**

- 整條：`card` 底、上方一條 `line` 細線、沒有陰影；最底下加 `env(safe-area-inset-bottom)`。
- 內容置中，最寬 576px；左右內距 8px、上下 6px。
- 每一格平均分寬，高 52px：上面是圖示、下面是 11px 的字，中間隔 6px。
- **目前所在頁**：圖示外面包一顆 44×28 的全圓膠囊，`accent` 底、`accent-on` 圖示，加 1.5px `ink` 邊框與 2px 實心底邊（`btn-pop-sm`）；字變粗、變 `ink`。
- 其他頁：字與圖示是 `ink-soft`，滑過變 `ink`。

**電腦（≥1024px）：變成左邊的直欄**

- 寬 208px，貼齊左邊、上下滿版；右邊一條 `line` 細線。
- 每一格高 44px、橫排：膠囊圖示在左、14px 的字在右，中間隔 12px；格與格隔 4px；上下內距 24px、左右 12px。

圖示一律用 lucide，20px、線寬 1.75。

---

## 六、卡片與資訊元件

### 6-1 區塊卡片（SectionCard）

```
rounded-tile ＋ 1px line 邊 ＋ card 底 ＋ shadow-card
內距 16px（≥640px 時 20px）
標題列：[32px 實色圖示格] 10px [18px 區塊標題] …… [右邊的小字或小按鈕，14px ink-soft]
標題列與內容之間：12px
```

### 6-2 摘要方塊（SummaryTile）

整塊用色系的 `block` 當底、`on` 當字。`rounded-tile`，內距 12px（≥640px 時 16px／14px）。
- 第一行：左邊 24px 圖示，右邊可以貼一張小貼紙或「讀不到」標記。
- 第二行：大數字（往下 8px）。
- 第三行：12px 的短標籤，透明度 85%。
- 可以點的話：滑過 `brightness-95`。

### 6-3 圖示格（IconBadge）

32×32、`rounded-badge`，裡面的圖示 18px。
- 清單裡用淺色版：`soft` 底＋`icon` 色。
- 區塊標題用實色版：`block` 底＋`on` 色。

### 6-4 小標籤（Pill）與貼紙（Sticker）

- Pill：`rounded-badge`、內距 8px／2px、12px、500；`soft` 底＋`ink` 字。
- Sticker：全圓、內距 8px／2px、12px、700；`ink` 底配亮色字。用在「達標」這類成就，可以微微轉 3 度。
- 兩者都要把意思寫成字，不能只靠顏色。

### 6-5 清單列

```
每一列最少高 44px（設定選單那種較大的列 56px）
[圖示格或勾選框] 12px [文字，佔滿剩下的寬] [右邊的數字或說明，14px ink-soft] [箭頭 20px ink-faint]
列與列之間：1px line 分隔線（第一列上面不畫）
可以點的列：滑過 neutral-soft 底、按下 line 底，圓角 rounded-badge
```

- 勾選框：20×20、`rounded-md`、1.5px 邊；打勾後 `accent` 底＋`accent-on` 的勾。
- 完成的項目：`ink-faint`＋刪除線。
- 清單裡的時間、金額重點：`font-num` 800、14px、`tabular-nums`。

### 6-6 進度條

高 6px、全圓；底槽 `neutral-soft`（放在淺色底上時改用 `card`）；填色用色系的 `icon`。

### 6-7 提示與狀態

- 錯誤卡：`danger-soft` 底、`danger-ink` 字、`rounded-badge`、內距 12px；左邊 20px 的警告圖示（`danger-icon`），文字 14px。
- 行內提示：`rounded-badge`、內距 12px／8px、14px。
- 空狀態：一行 14px 的 `ink-soft` 文字，上下 8px，不畫圖。
- 載入中：灰色骨架，`animate-pulse`，每列一個 32px 方塊＋一條 12px 高的橫條，用 `neutral-soft`。

### 6-8 彈出面板

- 底部抽屜：後面蓋一層 `ink` 25% 透明的遮罩；面板貼齊底部。
- 需要專心做完的流程（例如一整套輸入）：整頁蓋上去，`card` 底。

---

## 七、按鈕與輸入框

所有可以按的東西都要有：滑過、按下、停用、鍵盤焦點四種狀態。
焦點框統一：`outline-offset-2 focus-visible:outline-2 focus-visible:outline-focus`。
停用：`opacity` 40～60%＋`cursor-not-allowed`。

### 7-1 硬邊立體（btn-pop）的做法

```css
.btn-pop {            /* 亮色與白底的按鈕 */
  border: 1.5px solid ink;
  box-shadow: 0 3px 0 ink;
  transition: transform 0.08s, box-shadow 0.08s, background-color 0.15s;
}
.btn-pop:active:not(:disabled) { transform: translateY(3px); box-shadow: 0 0 0 ink; }

.btn-pop-dark {       /* ink 底的深色按鈕：底邊改用 neutral-icon */
  box-shadow: 0 3px 0 neutral-icon;
}
.btn-pop-dark:active:not(:disabled) { transform: translateY(3px); box-shadow: 0 0 0 neutral-icon; }

.btn-pop-sm {         /* 導覽列的小膠囊：不會壓下去 */
  border: 1.5px solid ink;
  box-shadow: 0 2px 0 ink;
}
```

### 7-2 三種按鈕

| 種類 | 外觀 | 什麼時候用 |
|---|---|---|
| 主要 | `btn-pop`＋`accent` 底＋`accent-on` 字，滑過 `accent-hover` | 一個畫面最重要的那一個動作（儲存、送出） |
| 次要 | `btn-pop`＋`card` 底＋`ink` 字，滑過 `neutral-soft`、按下 `line` | 新增、取消、其他選項 |
| 深色 | `btn-pop-dark`＋`ink` 底＋`card` 字 | 需要壓得住的確認動作；一個畫面最多一顆 |

共同規格：`rounded-badge`、高 40px（較密的地方 36px、重要的 44px）、左右內距 12～16px、14px、700；有圖示時圖示 16px、與文字隔 4px。

### 7-3 輸入框

高 40px、`rounded-badge`、1px `line` 邊、`card` 底、左右內距 12px；placeholder 用 `ink-faint`；滑過邊變 `ink-faint`；焦點用統一的焦點框；停用 60% 透明。
輸入框與旁邊的按鈕同高，中間隔 8px。

### 7-4 圖示按鈕

40×40、`rounded-badge`、沒有邊；圖示 20px、`ink-soft`；滑過 `neutral-soft` 底＋`ink`；按下 `line` 底。

### 7-5 文字按鈕（返回、「全部」這類）

高 36～40px、`rounded-badge`、14px、`ink-soft`，滑過變 `ink`（可加 `neutral-soft` 底）。

---

## 八、間距速查

以 4px 為單位。最常用的幾個：

| 值 | 用在哪裡 |
|---|---|
| 4px | 圖示與文字、標題與下面的小字 |
| 8px | 同一列裡的元件之間、輸入框與按鈕、摘要方塊之間 |
| 12px | 卡片與卡片、卡片標題與內容、清單列裡圖示與文字、小卡片的內距 |
| 16px | 卡片內距、頁面左右留白、大區塊之間 |
| 20～24px | 寬螢幕的卡片內距與頁面留白 |

觸控目標：可以按的東西最少 40px 高，清單列 44px。

---

## 九、不要做的事

- 不要在元件裡寫死色碼。
- 不要圓角套同樣大小的圓角（外 24 → 內 16 → 再內 12）。
- 不要用漸層、內陰影、浮雕、毛玻璃。
- 不要用 emoji 當圖示。
- 不要一個畫面放兩顆以上的主要按鈕。
- 不要只靠顏色傳達意思（達標、錯誤都要有字或圖示）。

---

## 十、套到 lite-ynab 時的對照

lite-ynab 是 Tailwind v3（設定在 `tailwind.config.ts`），儀表板是 v4（設定在 CSS）；骨架相同，只是寫的位置不同。

| 骨架元件 | lite-ynab 現有的對應 |
|---|---|
| 頂部列 | `src/components/m3/AppBar.tsx` |
| 區塊卡片 | `src/components/m3/Card.tsx` |
| 三種按鈕 | `src/components/m3/Button.tsx`、`Fab.tsx` |
| 小標籤 | `src/components/m3/Chip.tsx` |
| 輸入框 | `src/components/m3/TextField.tsx` |
| 進度條 | `src/components/m3/Progress.tsx` |
| 金額數字 | `src/components/m3/MoneyText.tsx`（改用 `font-num`） |
| 導覽列 | `src/components/BottomNav.tsx`（五格，中間「記一筆」維持凸出的主要按鈕） |

lite-ynab 自己的規則照舊，優先於這份：

- 純數字輸入框置中；文字輸入框靠左。
- 大項分類各有固定、可分辨的顏色，新建的大項自動分到不同色。
- 金額顏色有固定意思：收入、支出、剩餘、超支各一個色系。
- 文字一律繁體中文、台灣用語。
