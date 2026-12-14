"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TabScroller } from "@/components/layout/tab-scroller";
import { activeTabHref, discoverTabs } from "@/lib/discover";
import { cn } from "@/lib/utils";

/** 지금 경로를 활성으로 표시한 탐색 탭 (DiscoverTabs의 Suspense 안에서만 쓴다) */
export function ActiveTabList({ pinnedTag, adult }: { pinnedTag: string | null; adult: boolean }) {
  return <TabList pathname={usePathname()} pinnedTag={pinnedTag} adult={adult} />;
}

export function TabList({ pathname, pinnedTag, adult = false }: { pathname: string | null; pinnedTag: string | null; adult?: boolean }) {
  const tabs = discoverTabs(pinnedTag, { adult });
  const active = pathname === null ? null : activeTabHref(tabs, pathname);
  // 좁은 화면에서는 고른 탭이 오른쪽 끝에 숨지 않게 TabScroller가 가운데로 옮긴다.
  return (
    <div className="-mx-4 border-b border-border/60 sm:-mx-6">
      <TabScroller active={active ?? ""}>
        <nav aria-label="캐릭터 탐색" className="flex w-max min-w-full gap-1 px-4 sm:px-6">
          {tabs.map((t) => {
            const current = t.href === active;
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative flex shrink-0 items-center gap-1 px-3 py-3 text-sm font-medium text-muted-foreground transition hover:text-foreground",
                  current && "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary",
                )}
              >
                {t.label}
                {t.adult && (
                  <span className="rounded bg-red-600/90 px-1 text-[9px] font-bold leading-4 text-white" aria-label="성인">
                    19
                  </span>
                )}
                {t.event && <span className="rounded bg-primary/15 px-1 text-[9px] font-bold leading-4 text-primary">이벤트</span>}
              </Link>
            );
          })}
        </nav>
      </TabScroller>
    </div>
  );
}
