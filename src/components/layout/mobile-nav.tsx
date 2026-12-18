"use client";

import { useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/logo";
import { ThemeMenu } from "./theme-menu";
import { SidebarNav, type NavBadges } from "./sidebar-nav";

/** 공통 전체 메뉴. 사이드바와 같은 묶음에 크라운 충전·마이와 최근 대화까지 모두 담는다 */
export function MobileNav({ recent, badges }: { recent: ReactNode; badges?: NavBadges }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="-ml-1 size-[40px] rounded-full [&_svg]:size-[20px]" aria-label="메뉴 열기">
          <Menu className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        showCloseButton={false}
        aria-describedby={undefined}
        className="w-[min(18rem,85vw)] gap-0 border-border/60 bg-sidebar p-0"
      >
        <SheetHeader className="flex h-[var(--header-height)] shrink-0 flex-row items-center justify-between gap-2 border-b border-border/60 py-0 pl-5 pr-2">
          <SheetTitle asChild>
            <div onClick={close}>
              <Logo />
            </div>
          </SheetTitle>
          <div className="ml-auto sm:hidden"><ThemeMenu /></div>
          <SheetClose asChild>
            <Button variant="ghost" size="icon" className="size-9 rounded-full text-muted-foreground" aria-label="메뉴 닫기">
              <X className="size-5" />
            </Button>
          </SheetClose>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-4">
          <SidebarNav onNavigate={close} badges={badges} />
          <div onClick={close}>{recent}</div>
        </div>
        <p className="shrink-0 border-t border-border/60 px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 text-[11px] leading-relaxed text-muted-foreground/80">
          캐릭터의 답변은 AI가 생성한 창작물입니다.
        </p>
      </SheetContent>
    </Sheet>
  );
}
