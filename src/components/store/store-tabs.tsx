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

/** 상점 탭 (쿼리스트링 ?tab=) */
export function StoreTabs({ active }: { active: StoreTab }) {
  return (
    <nav aria-label="상점 메뉴" className="grid grid-cols-4 gap-1 rounded-xl border border-border/70 bg-card p-1">
      {STORE_TABS.map((tab) => {
        const { label, icon: Icon } = TAB_META[tab];
        const current = tab === active;
        return (
          <Link
            key={tab}
            href={storeHref(tab)}
            scroll={false}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground sm:text-sm",
              current && "bg-primary/15 text-primary hover:text-primary",
            )}
          >
            <Icon className="hidden size-4 sm:block" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
