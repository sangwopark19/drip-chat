"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { IntentLink } from "./intent-link";
import { isActivePath, NAV_ITEMS } from "./nav-items";

const HIDDEN = [/^\/chat\//, /^\/character\/new/, /^\/admin/, /^\/character\/[^/]+(?:\/edit)?\/?$/];

/**
 * 1024px 미만에서 화면 아래에 떠 있는 메뉴. 대화방·제작·관리자처럼 자체 입력창이나 메뉴가 있는 화면과,
 * 대화 버튼을 바닥에 고정하는 작품 상세에서는 숨긴다.
 * 차지하는 높이는 globals.css의 --bottom-nav다. 화면 바닥에 붙이는 다른 요소도 이 값만큼 올린다.
 */
export function BottomNav() {
  return (
    <Suspense fallback={null}>
      <BottomNavInner />
    </Suspense>
  );
}

function BottomNavInner() {
  const pathname = usePathname();
  if (HIDDEN.some((path) => path.test(pathname))) return null;
  return (
    <>
      <div aria-hidden className="h-[var(--bottom-nav)] shrink-0 lg:hidden" />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:hidden">
        <nav
          aria-label="주요 화면"
          className="pointer-events-auto mx-auto grid h-[var(--bottom-nav-height)] max-w-md grid-cols-4 rounded-full border border-border bg-card/90 px-2 shadow-[0_10px_30px_rgb(0_0_0/0.18)] backdrop-blur-[14px] dark:shadow-[0_10px_30px_rgb(0_0_0/0.45)]"
        >
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
            <IntentLink
              key={href}
              href={href}
              aria-current={isActivePath(pathname, href) ? "page" : undefined}
              className="flex flex-col items-center justify-center gap-[3px] rounded-full text-label font-semibold text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:-outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary aria-[current=page]:text-primary"
            >
              <Icon aria-hidden className="size-[22px]" strokeWidth={1.9} />
              {label}
            </IntentLink>
          ))}
        </nav>
      </div>
    </>
  );
}
