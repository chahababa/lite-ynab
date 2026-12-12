import type { Config } from "tailwindcss";

// =====================================================================
// v3.0 個人儀表板骨架 ＋ 配色 A「海軍藍＋向日葵黃」（2026-12-12 Matt 選定）
// =====================================================================
// 骨架說明：design/SKELETON-STYLE.md；配色與規則：design/DESIGN-SPEC.md
// 舊的 Material 3 名稱（primary、surface、on-surface…）沿用，只換值。
// =====================================================================

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // ---- 骨架的語意色（design/SKELETON-STYLE.md；配色 A「海軍藍＋向日葵黃」）----
        page: "#f6efe0",
        card: "#fffdf8",
        ink: {
          DEFAULT: "#14213d",
          soft: "#4f5a73",
          faint: "#6f7890",
        },
        line: "#e6dcc6",
        accent: {
          DEFAULT: "#ffc933",
          hover: "#f5bb14",
          on: "#14213d",
        },
        neutral: {
          soft: "#efe6d2",
          icon: "#8b93a8",
        },
        // 大色塊（摘要方塊）：block＝底、on＝上面的字
        tone: {
          "income-block": "#8fe0c2",
          "expense-block": "#ff9a8a",
          "remain-block": "#14213d",
          "remain-on": "#ffc933",
        },

        // ---- 沿用的舊名稱（元件裡大量使用），值換成配色 A ----
        // primary＝可以放在白底上的互動色（連結、選取中的邊框、進度條），不是主要按鈕的底色；主要按鈕用 accent。
        primary: {
          DEFAULT: "#2f55c9",
          on: "#ffffff",
          container: "#dfe5f3",
          "on-container": "#14213d",
        },
        secondary: {
          DEFAULT: "#4f5a73",
          container: "#e7dfcd",
          "on-container": "#14213d",
        },
        tertiary: {
          DEFAULT: "#6b3fa0",
          container: "#ecdff7",
        },
        background: "#f6efe0",
        surface: {
          DEFAULT: "#fffdf8",
          dim: "#f1e9d8",
          "container-lowest": "#fffdf8",
          "container-low": "#faf5e9",
          container: "#f4ecdb",
          "container-high": "#efe6d2",
          "container-highest": "#e8dec7",
        },
        "on-surface": {
          DEFAULT: "#14213d",
          variant: "#4f5a73",
        },
        outline: {
          DEFAULT: "#e6dcc6",
          variant: "#cfc3a6",
        },
        // ---- 金額的語意色 ----
        money: {
          income: "#0f7a5a",
          "income-container": "#d9f5ea",
          expense: "#c93421",
          "expense-container": "#ffe3dd",
          remain: "#2f55c9",
          "remain-container": "#dfe5f3",
          warn: "#a85a00",
          "warn-container": "#ffe6c7",
        },
        // ---- 大項分類的固定顏色 ----
        cat: {
          food: "#d9620b",
          transport: "#2f55c9",
          shop: "#7b3fc4",
          home: "#0f7a5a",
          health: "#c92a6b",
          fun: "#0b7c8a",
        },
      },

      fontFamily: {
        sans: ["var(--font-sora)", "var(--font-noto-sans-tc)", "Microsoft JhengHei", "PingFang TC", "system-ui", "sans-serif"],
        // 一般數字：跟內文同一套字，靠 tabular-nums 對齊（舊名稱 font-mono 沿用）。
        mono: ["var(--font-sora)", "var(--font-noto-sans-tc)", "Microsoft JhengHei", "sans-serif"],
        // 大數字與標題：粗黑的 Archivo。
        num: ["var(--font-archivo)", "var(--font-noto-sans-tc)", "Microsoft JhengHei", "sans-serif"],
      },

      fontSize: {
        // ---- M3 type scale ----
        "label-sm": ["11px", { lineHeight: "16px", fontWeight: "500", letterSpacing: "0.04em" }],
        "label-md": ["12px", { lineHeight: "16px", fontWeight: "500", letterSpacing: "0.04em" }],
        "body-sm": ["12px", { lineHeight: "16px" }],
        "body-md": ["14px", { lineHeight: "20px" }],
        "body-lg": ["16px", { lineHeight: "24px" }],
        "title-sm": ["14px", { lineHeight: "20px", fontWeight: "500" }],
        "title-md": ["16px", { lineHeight: "24px", fontWeight: "500" }],
        "title-lg": ["22px", { lineHeight: "28px", fontWeight: "800" }],
        "headline-sm": ["24px", { lineHeight: "32px", fontWeight: "800" }],
        "headline-md": ["28px", { lineHeight: "36px", fontWeight: "800" }],
        "display-sm": ["36px", { lineHeight: "44px", fontWeight: "800" }],
        // ---- M3 number scale (use with font-mono) ----
        "num-hero": ["56px", { lineHeight: "64px", fontWeight: "800", letterSpacing: "-0.01em" }],
        "num-display": ["36px", { lineHeight: "44px", fontWeight: "800", letterSpacing: "-0.01em" }],
        "num-title": ["24px", { lineHeight: "32px", fontWeight: "800", letterSpacing: "-0.01em" }],
      },

      borderRadius: {
        // 骨架：外層卡片 tile 24 → 卡片裡的方塊 inner 16 → 按鈕、輸入框、標籤 badge 12
        tile: "24px",
        inner: "16px",
        badge: "12px",
        // 舊名稱沿用：xs（輸入框）、sm（小標籤、選單列）都對到 badge；md 對到 inner；lg 對到 tile
        xs: "12px",
        sm: "12px",
        md: "16px",
        lg: "24px",
        full: "9999px",
      },

      boxShadow: {
        card: "0 1px 0 rgb(20 33 61 / 0.04), 0 8px 24px -14px rgb(20 33 61 / 0.2)",
        "elev-1": "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.06)",
        "elev-2": "0 1px 2px rgba(16,24,40,0.06), 0 4px 8px rgba(16,24,40,0.08)",
        "elev-3": "0 4px 8px rgba(16,24,40,0.08), 0 12px 24px rgba(16,24,40,0.10)",
      },

      transitionDuration: {
        "m3-short": "150ms",
        "m3-medium": "250ms",
        "m3-long": "400ms",
      },

      transitionTimingFunction: {
        "m3-standard": "cubic-bezier(0.2, 0, 0, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
