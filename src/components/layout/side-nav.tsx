"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { IntentLink } from "./intent-link";
import { isActivePath, NAV_ITEMS } from "./nav-items";

/**
 * 1024px 이상에서 모든 화면 왼쪽에 두는 메뉴. 폭은 globals.css의 --sidebar-width다.
 * usePathname()은 요청 시점 값이므로 Suspense 안에서 읽고, 프리렌더에는 활성 표시 없는 메뉴를 쓴다.
 */
export function SideNav() {
  return (
    <div className="sticky top-0 hidden h-dvh w-[var(--sidebar-width)] shrink-0 flex-col gap-3.5 overflow-y-auto border-r border-border px-3 py-[18px] lg:flex">
      <Logo className="self-start px-2.5" />
      <Suspense fallback={<NavList pathname={null} />}>
        <ActiveNav />
      </Suspense>
    </div>
  );
}

function ActiveNav() {
  return <NavList pathname={usePathname()} />;
}

function NavList({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="주요 화면" className="flex flex-col gap-1">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
        <IntentLink
          key={href}
          href={href}
          aria-current={pathname !== null && isActivePath(pathname, href) ? "page" : undefined}
          className="flex min-h-[46px] items-center gap-3 rounded-full px-3 text-body font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:-outline-offset-2 aria-[current=page]:bg-muted aria-[current=page]:text-primary"
        >
          <Icon aria-hidden className="size-[22px] shrink-0" strokeWidth={1.9} />
          {label}
        </IntentLink>
      ))}
    </nav>
  );
}
