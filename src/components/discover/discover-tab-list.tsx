"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { IntentLink } from "@/components/layout/intent-link";
import { TabScroller } from "@/components/layout/tab-scroller";
import { useChoiceNavigation } from "@/components/layout/use-choice-navigation";
import { activeTabHref, discoverTabs, stockedTabs, type TabCounts } from "@/lib/discover";
import { PAIRING_CHIP_MIN } from "@/lib/pairing";
import { cn } from "@/lib/utils";

type TabInfo = { pinnedTag: string | null; adult: boolean; counts: TabCounts | null };

/** 이 브라우저에서 마지막으로 그린 탭 구성. 탭을 옮길 때마다 탭 줄이 비었다 채워지지 않게 한다 */
let known: TabInfo | null = null;

/** 탭 구성을 읽는 동안. 이미 아는 구성이 있으면 그대로 그리고, 처음 여는 화면에서는 줄 높이만 잡는다 */
export function PendingTabList() {
  if (known) return <TabList {...known} />;
  return (
    <div aria-hidden className="flex h-11 items-center gap-5 px-1">
      {["w-8", "w-8", "w-8", "w-10", "w-8"].map((width, i) => <span key={i} className={cn("h-4 animate-pulse rounded bg-muted", width)} />)}
    </div>
  );
}

/** 지금 경로를 활성으로 표시한 탐색 탭 (DiscoverPage의 Suspense 안에서만 쓴다) */
export function ActiveTabList(info: TabInfo) {
  useEffect(() => { known = info; });
  return <TabList {...info} />;
}

function TabList({ pinnedTag, adult, counts }: TabInfo) {
  const pathname = usePathname();
  const all = discoverTabs(pinnedTag, { adult });
  const here = activeTabHref(all, pathname);
  const tabs = stockedTabs(all, counts, PAIRING_CHIP_MIN, here);
  const { target, navigate } = useChoiceNavigation({ scroll: true });
  const active = target ?? here;
  // 좁은 화면에서는 고른 탭이 오른쪽 끝에 숨지 않게 TabScroller가 가운데로 옮긴다.
  return (
    <div className="min-w-0 flex-1">
      <TabScroller active={active ?? ""}>
        <nav aria-busy={!!target} aria-label="작품 탐색" className="flex w-max min-w-full gap-2 lg:gap-4">
          {tabs.map((t) => {
            const current = t.href === active;
            return (
              <IntentLink
                key={t.href}
                href={t.href}
                onNavigate={navigate(t.href, false)}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 px-1.5 text-body font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:-outline-offset-2",
                  current && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full after:bg-primary hover:text-primary",
                )}
              >
                {t.href === "/" ? "추천" : t.label}
                {t.adult && (
                  <span className="rounded bg-red-600/90 px-1 text-xs font-bold leading-4 text-white" aria-label="성인">
                    19
                  </span>
                )}
                {t.event && <span className="rounded bg-primary/15 px-1 text-xs font-bold leading-4 text-primary">이벤트</span>}
              </IntentLink>
            );
          })}
        </nav>
      </TabScroller>
    </div>
  );
}
