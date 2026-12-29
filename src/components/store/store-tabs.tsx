"use client";

import Link from "next/link";
import { CalendarHeart, Coins, Receipt, Ticket, type LucideIcon } from "lucide-react";
import { useChoiceNavigation } from "@/components/layout/use-choice-navigation";
import { cn } from "@/lib/utils";
import { STORE_TABS, storeHref, type StoreTab } from "./store-href";

const TAB_META: Record<StoreTab, { label: string; icon: LucideIcon }> = {
  charge: { label: "충전", icon: Coins },
  pass: { label: "이용권", icon: Ticket },
  rewards: { label: "리워드", icon: CalendarHeart },
  history: { label: "이용 내역", icon: Receipt },
};

/** 상점 탭 (쿼리스트링 ?tab=). 제작자 프로필·상세의 밑줄 탭(creator/link-tabs.tsx)과 같은 모양을 네 칸에 나눠 쓴다 */
export function StoreTabs({ active, fromRoom = false }: { active: StoreTab; fromRoom?: boolean }) {
  const { target, navigate } = useChoiceNavigation();
  return (
    <nav aria-busy={!!target} aria-label="상점 메뉴" className="grid grid-cols-4 border-b border-border/70">
      {STORE_TABS.map((tab) => {
        const { label, icon: Icon } = TAB_META[tab];
        const href = storeHref(tab, { fromRoom });
        const current = target ? href === target : tab === active;
        return (
          <Link
            key={tab}
            href={href}
            onNavigate={navigate(href, false)}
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
