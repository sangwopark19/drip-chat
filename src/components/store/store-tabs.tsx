import Link from "next/link";
import { CalendarHeart, Coins, Receipt, Ticket, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const STORE_TABS = ["charge", "pass", "rewards", "history"] as const;
export type StoreTab = (typeof STORE_TABS)[number];

const TAB_META: Record<StoreTab, { label: string; icon: LucideIcon }> = {
  charge: { label: "충전", icon: Coins },
  pass: { label: "이용권", icon: Ticket },
  rewards: { label: "리워드", icon: CalendarHeart },
  history: { label: "이용 내역", icon: Receipt },
};

export function parseStoreTab(value: string | undefined): StoreTab {
  return (STORE_TABS as readonly string[]).includes(value ?? "") ? (value as StoreTab) : "charge";
}

export function storeHref(tab: StoreTab, extra: Record<string, string> = {}) {
  const params = new URLSearchParams(tab === "charge" ? extra : { tab, ...extra });
  const qs = params.toString();
  return qs ? `/store?${qs}` : "/store";
}

/** 상점 탭 (쿼리스트링 ?tab=). 제작자 프로필·상세의 밑줄 탭(creator/link-tabs.tsx)과 같은 모양을 네 칸에 나눠 쓴다 */
export function StoreTabs({ active, fromRoom = false }: { active: StoreTab; fromRoom?: boolean }) {
  return (
    <nav aria-label="상점 메뉴" className="grid grid-cols-4 border-b border-border/70">
      {STORE_TABS.map((tab) => {
        const { label, icon: Icon } = TAB_META[tab];
        const current = tab === active;
        return (
          <Link
            key={tab}
            href={storeHref(tab, fromRoom ? { from: "chat" } : {})}
            scroll={false}
            aria-current={current ? "page" : undefined}
            className={cn(
              "-mb-px flex h-11 items-center justify-center gap-1.5 border-b-2 text-sm font-medium transition-colors",
              current ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon aria-hidden className={cn("hidden size-4 sm:block", current ? "text-primary" : "text-muted-foreground")} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
