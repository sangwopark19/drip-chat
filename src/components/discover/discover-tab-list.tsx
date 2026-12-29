"use client";

import { usePathname } from "next/navigation";
import { IntentLink } from "@/components/layout/intent-link";
import { TabScroller } from "@/components/layout/tab-scroller";
import { activeTabHref, discoverTabs } from "@/lib/discover";
import { useChoiceNavigation } from "@/components/layout/use-choice-navigation";
import { cn } from "@/lib/utils";

/** 지금 경로를 활성으로 표시한 탐색 탭 (DiscoverTabs의 Suspense 안에서만 쓴다) */
export function ActiveTabList({ pinnedTag, adult }: { pinnedTag: string | null; adult: boolean }) {
  return <TabList pathname={usePathname()} pinnedTag={pinnedTag} adult={adult} />;
}

export function TabList({ pathname, pinnedTag, adult = false }: { pathname: string | null; pinnedTag: string | null; adult?: boolean }) {
  const tabs = discoverTabs(pinnedTag, { adult });
  const { target, navigate } = useChoiceNavigation({ scroll: true });
  const active = target ?? (pathname === null ? null : activeTabHref(tabs, pathname));
  // 좁은 화면에서는 고른 탭이 오른쪽 끝에 숨지 않게 TabScroller가 가운데로 옮긴다.
  return (
    <div className="min-w-0 flex-1">
      <TabScroller active={active ?? ""}>
        <nav aria-busy={!!target} aria-label="캐릭터 탐색" className="flex w-max min-w-full gap-3 lg:gap-5">
          {tabs.map((t) => {
            const current = t.href === active;
            return (
              <IntentLink
                key={t.href}
                href={t.href}
                onNavigate={navigate(t.href, false)}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative flex h-11 min-w-8 shrink-0 items-center justify-center px-1 gap-1 text-base font-semibold transition hover:text-primary lg:h-14",
                  t.href === "/ranking" && "lg:hidden",
                  current && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full after:bg-primary",
                )}
              >
                {t.href === "/" ? "추천" : t.label}
                {t.adult && (
                  <span className="rounded bg-red-600/90 px-1 text-[9px] font-bold leading-4 text-white" aria-label="성인">
                    19
                  </span>
                )}
                {t.event && <span className="rounded bg-primary/15 px-1 text-[9px] font-bold leading-4 text-primary">이벤트</span>}
              </IntentLink>
            );
          })}
        </nav>
      </TabScroller>
    </div>
  );
}
