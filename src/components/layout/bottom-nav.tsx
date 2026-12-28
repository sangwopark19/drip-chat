"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { IntentLink } from "./intent-link";
import { BOTTOM_NAV, isActivePath } from "./nav-items";

/** 모바일 하단 탭. 대화방·제작 화면처럼 자체 입력창이 있는 화면에서는 숨긴다. */
export function BottomNav() {
  return (
    <Suspense fallback={null}>
      <BottomNavInner />
    </Suspense>
  );
}

const HIDDEN_PREFIXES = ["/chat/", "/character/new", "/admin"];

/*
 * 작품 상세는 고정 대화 버튼만 쓴다. 탭이 있는 화면에서 높이 3.75rem은
 * 쿠키 안내 위치(layout.tsx의 4.25rem)가 함께 기대는 값이다. 바꾸면 그쪽도 같이 바꾼다.
 */
function BottomNavInner() {
  const pathname = usePathname();
  if (HIDDEN_PREFIXES.some((p) => pathname.startsWith(p)) || /^\/character\/[^/]+(?:\/edit)?\/?$/.test(pathname)) return null;
  return (
    <>
      {pathname === "/" && (
        <nav aria-label="주요 화면" className="fixed inset-y-0 left-0 z-40 hidden w-14 flex-col items-center gap-2 overflow-y-auto border-r bg-background pt-3 lg:flex">
          {BOTTOM_NAV.map(({ href, label, icon: Icon }) => (
            <IntentLink key={href} href={href} aria-label={label} title={label} aria-current={pathname === href ? "page" : undefined}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground">
              <Icon aria-hidden className="size-[22px]" strokeWidth={2} />
            </IntentLink>
          ))}
        </nav>
      )}
      <div aria-hidden className="h-[calc(3.75rem+env(safe-area-inset-bottom))] lg:hidden" />
      <nav
        aria-label="하단 메뉴"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border/60 bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_rgb(0_0_0/0.04)] backdrop-blur-md lg:hidden"
      >
        {BOTTOM_NAV.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          return (
            <IntentLink
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-[3.75rem] flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active && "font-semibold text-primary",
              )}
            >
              <Icon aria-hidden className="size-[22px]" strokeWidth={active ? 2.1 : 1.8} />
              {label}
            </IntentLink>
          );
        })}
      </nav>
    </>
  );
}

export function PrimaryNav() {
  return <Suspense fallback={<PrimaryLinks />}><ActiveLinks /></Suspense>;
}

function ActiveLinks() {
  const pathname = usePathname();
  if (pathname === "/") return <div data-home-nav className="ml-5 hidden lg:block"><HomeLinks /></div>;
  return <PrimaryLinks pathname={pathname} />;
}

export function HomeLinks() {
  return (
    <nav aria-label="캐릭터 탐색" className="flex items-center gap-4 text-[17px] font-bold lg:gap-6 lg:text-lg">
      <IntentLink href="/" aria-current="page" className="flex h-11 items-center lg:border-b-2 lg:border-primary lg:text-primary">홈</IntentLink>
      <IntentLink href="/tags" className="flex h-11 items-center text-muted-foreground hover:text-foreground">태그</IntentLink>
      <IntentLink href="/ranking" className="flex h-11 items-center text-muted-foreground hover:text-foreground">랭킹</IntentLink>
    </nav>
  );
}

function PrimaryLinks({ pathname }: { pathname?: string }) {
  return (
    <nav aria-label="주요 화면" className="ml-5 hidden shrink-0 gap-6 font-semibold lg:flex xl:ml-8 xl:gap-7 @max-[58rem]/appbar:ml-1 @max-[58rem]/appbar:gap-2">
      {BOTTOM_NAV.map(({ href, label }) => (
        <IntentLink key={href} href={href} aria-current={pathname && isActivePath(pathname, href) ? "page" : undefined}
          className="flex min-h-11 items-center hover:text-primary aria-[current=page]:text-primary">{label}</IntentLink>
      ))}
    </nav>
  );
}
