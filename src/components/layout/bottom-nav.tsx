"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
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

function BottomNavInner() {
  const pathname = usePathname();
  if (HIDDEN_PREFIXES.some((p) => pathname.startsWith(p)) || /^\/character\/[^/]+\/edit/.test(pathname)) return null;
  return (
    <>
      <div aria-hidden className="h-[calc(3.75rem+env(safe-area-inset-bottom))] lg:hidden" />
      <nav
        aria-label="하단 메뉴"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border/60 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        {BOTTOM_NAV.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          const create = href === "/character/new";
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex h-[3.75rem] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground",
                active && "text-foreground",
              )}
            >
              {create ? (
                <span className="bg-brand flex size-8 items-center justify-center rounded-full text-white shadow-md shadow-primary/30">
                  <Icon className="size-4" />
                </span>
              ) : (
                <Icon className={cn("size-5", active && "text-primary")} />
              )}
              {label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
