"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/", label: "홈" },
  { href: "/ranking", label: "랭킹" },
  { href: "/new", label: "신작" },
  { href: "/official", label: "공식" },
  { href: "/categories", label: "카테고리" },
  { href: "/tags", label: "태그" },
];

export function DiscoverTabs() {
  return (
    <Suspense fallback={<TabList pathname={null} />}>
      <ActiveTabs />
    </Suspense>
  );
}

function ActiveTabs() {
  return <TabList pathname={usePathname()} />;
}

function TabList({ pathname }: { pathname: string | null }) {
  return (
    <nav className="scrollbar-none -mx-4 flex gap-1 overflow-x-auto border-b border-border/60 px-4 sm:-mx-6 sm:px-6">
      {TABS.map((t) => {
        const active =
          pathname !== null &&
          (t.href === "/" ? pathname === "/" : pathname.startsWith(t.href) || (t.href === "/categories" && pathname.startsWith("/category")));
        return (
          <Link
            key={t.href}
            href={t.href}
            className={cn(
              "relative shrink-0 px-3 py-3 text-sm font-medium text-muted-foreground transition hover:text-foreground",
              active && "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
