"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PieChart, Plus, ReceiptText, Settings, WalletCards } from "lucide-react";

import { useCtbcPendingCount } from "@/lib/useCtbcPendingCount";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: typeof Plus;
  isPrimary?: boolean;
  badge?: number;
};

export function BottomNav() {
  const pathname = usePathname();
  // 換頁時重新讀取，確認完幾筆後數字會跟著更新
  const pendingCount = useCtbcPendingCount(pathname);
  return <BottomNavView pathname={pathname} pendingCount={pendingCount} />;
}

/** 只負責畫面：pendingCount 是刷卡待確認的筆數，null 代表沒開中信收件匣。 */
export function BottomNavView({ pathname, pendingCount }: { pathname: string; pendingCount: number | null }) {
  // 登入頁與公開的隱私權政策頁不顯示導覽；快速記帳現在是首頁，必須有導覽列
  if (pathname === "/login" || pathname === "/privacy") {
    return null;
  }

  // 「刷卡待確認」的入口在記一筆與本月頁最上方（有待確認才出現），所以導覽列這格給更常用的「預算」。
  // 待確認的筆數用紅點掛在「本月」上（本月頁最上方就有刷卡待確認的入口）。記一筆固定在正中間，左右各兩個。
  const items: NavItem[] = [
    { href: "/month", label: "本月", icon: PieChart, badge: pendingCount ?? 0 },
    { href: "/budget-allocation", label: "預算", icon: WalletCards },
    { href: "/quick-entry", label: "記一筆", icon: Plus, isPrimary: true },
    { href: "/transactions", label: "交易", icon: ReceiptText },
    { href: "/settings", label: "設定", icon: Settings },
  ];

  return (
    <nav
      aria-label="主要導覽"
      className="fixed inset-x-0 bottom-0 z-[999] border-t border-outline-variant bg-surface pb-[env(safe-area-inset-bottom)] shadow-elev-2"
    >
      <div className="mx-auto grid h-16 w-full max-w-md grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          // 子頁面（例如預算精靈、設定底下各頁）也算在同一格
          const isActive = pathname === item.href || pathname.startsWith(item.href + "/");

          if (item.isPrimary) {
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label}
                className="flex items-center justify-center"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-on shadow-elev-2 transition-colors duration-m3-short hover:bg-primary/90 active:bg-primary/80">
                  <Icon className="h-6 w-6" />
                </span>
              </Link>
            );
          }

          // 說明文字刻意不用「N 筆刷卡待確認」：那是頁面最上方提醒連結的名稱，scripts/test-ctbc-inbox-local.mjs 靠它找連結。
          const badge = item.badge && item.badge > 0 ? item.badge : null;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              aria-label={badge ? `${item.label}（有 ${badge} 筆刷卡等你確認）` : undefined}
              className={cn(
                "flex flex-col items-center justify-center gap-1",
                isActive ? "text-primary" : "text-on-surface-variant hover:text-on-surface",
              )}
            >
              <span
                className={cn(
                  "relative flex h-7 w-14 items-center justify-center rounded-full transition-colors duration-m3-short",
                  isActive && "bg-primary-container",
                )}
              >
                <Icon className="h-5 w-5" />
                {badge ? (
                  <span className="absolute -top-1 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-money-expense px-1 font-mono text-[11px] font-medium leading-none tabular-nums text-primary-on">
                    {badge > 99 ? "99+" : badge}
                  </span>
                ) : null}
              </span>
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
