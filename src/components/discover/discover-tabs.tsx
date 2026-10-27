"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** 탐색 탭. match에 든 경로(앞부분 일치)에서도 활성으로 표시한다 */
const TABS: { href: string; label: string; match?: string[]; adult?: boolean }[] = [
  { href: "/", label: "홈" },
  { href: "/bl", label: "BL" },
  { href: "/hl", label: "HL" },
  { href: "/ranking", label: "랭킹" },
  { href: "/new", label: "신작 랭킹" },
  { href: "/drip-only", label: "드립 온리" },
  { href: "/official", label: "공식" },
  { href: "/categories", label: "카테고리", match: ["/category/"] },
  { href: "/tags", label: "태그" },
  { href: "/adult", label: "짜릿한", adult: true },
];

export function DiscoverTabs() {
  // usePathname은 Suspense 안에서만 읽고, 그 전에는 활성 표시 없이 그린다.
  return (
    <Suspense fallback={<TabList pathname={null} />}>
      <ActiveTabs />
    </Suspense>
  );
}

function ActiveTabs() {
  return <TabList pathname={usePathname()} />;
}

function isActive(tab: (typeof TABS)[number], pathname: string) {
  if (tab.href === "/") return pathname === "/";
  if (pathname === tab.href || pathname.startsWith(`${tab.href}/`)) return true;
  return tab.match?.some((m) => pathname.startsWith(m)) ?? false;
}

function TabList({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="캐릭터 탐색"
      className="scrollbar-none -mx-4 flex gap-1 overflow-x-auto border-b border-border/60 px-4 sm:-mx-6 sm:px-6"
    >
      {TABS.map((t) => {
        const active = pathname !== null && isActive(t, pathname);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex shrink-0 items-center gap-1 px-3 py-3 text-sm font-medium text-muted-foreground transition hover:text-foreground",
              active && "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary",
            )}
          >
            {t.label}
            {t.adult && (
              <span className="rounded bg-red-600/90 px-1 text-[9px] font-bold leading-4 text-white" aria-label="성인">
                19
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
