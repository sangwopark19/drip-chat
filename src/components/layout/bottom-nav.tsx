"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { BOTTOM_NAV, CREATE_HREF, isActivePath } from "./nav-items";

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
 * 높이 3.75rem은 캐릭터 상세의 하단 고정 대화 버튼(character/[id]/page.tsx)과
 * 쿠키 안내 위치(layout.tsx의 4.25rem)가 함께 기대는 값이다. 바꾸면 그쪽도 같이 바꾼다.
 */
function BottomNavInner() {
  const pathname = usePathname();
  if (HIDDEN_PREFIXES.some((p) => pathname.startsWith(p)) || /^\/character\/[^/]+\/edit/.test(pathname)) return null;
  return (
    <>
      <div aria-hidden className="h-[calc(3.75rem+env(safe-area-inset-bottom))] lg:hidden" />
      <nav
        aria-label="하단 메뉴"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border/60 bg-background/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_rgb(0_0_0/0.04)] backdrop-blur-md lg:hidden"
      >
        {BOTTOM_NAV.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          const create = href === CREATE_HREF;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-[3.75rem] flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                create && "gap-0.5 font-semibold text-foreground",
                active && "font-semibold text-primary",
              )}
            >
              {create ? (
                <span className="bg-brand flex size-9 items-center justify-center rounded-full text-white shadow-md shadow-primary/25">
                  <Icon aria-hidden className="size-[18px]" strokeWidth={2.4} />
                </span>
              ) : (
                <Icon aria-hidden className={cn("size-[22px]", active && "fill-primary/15")} strokeWidth={active ? 2.1 : 1.8} />
              )}
              {label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
