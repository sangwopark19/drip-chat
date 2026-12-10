import { Suspense } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { Logo } from "@/components/brand/logo";
import { DevNoteNavBadge } from "@/components/dev-notes/dev-note-nav-badge";
import { CookieConsent } from "@/components/legal/cookie-consent";
import { SiteFooter } from "@/components/legal/site-footer";
import { BottomNav } from "@/components/layout/bottom-nav";
import { FooterGate } from "@/components/layout/footer-gate";
import { SessionKeepAlive } from "@/components/layout/session-keep-alive";
import { GuestAccountNav } from "@/components/layout/guest-account-nav";
import { HeaderAccount } from "@/components/layout/header-account";
import { HeaderSearch } from "@/components/layout/header-search";
import { MobileNav } from "@/components/layout/mobile-nav";
import { RecentChats } from "@/components/layout/recent-chats";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { NotificationBell, NotificationBellFallback } from "@/components/notifications/notification-bell";
import { SuspendedBanner } from "@/components/settings/suspended-banner";
import { WithdrawalGate } from "@/components/settings/withdrawal-gate";
import { Skeleton } from "@/components/ui/skeleton";

export default function MainLayout({ children }: LayoutProps<"/">) {
  const recent = (
    <Suspense fallback={null}>
      <RecentChats />
    </Suspense>
  );
  const badges = {
    "/dev-notes": (
      <Suspense fallback={null}>
        <DevNoteNavBadge />
      </Suspense>
    ),
  };
  return (
    <div className="flex min-h-dvh">
      {/* 사이드바 메뉴가 길어 키보드 사용자가 바로 본문으로 갈 수 있게 한다 */}
      <a
        href="#main"
        className="sr-only rounded-lg bg-background px-4 py-2 text-sm font-semibold shadow-md ring-2 ring-ring focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50"
      >
        본문으로 건너뛰기
      </a>
      <aside className="sticky top-0 hidden h-dvh w-[var(--sidebar-width)] shrink-0 flex-col border-r border-border/60 bg-sidebar lg:flex">
        <div className="flex h-[var(--header-height)] shrink-0 items-center border-b border-border/60 px-5">
          <Logo />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-4 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
          <SidebarNav badges={badges} />
          <Suspense fallback={null}>
            <GuestAccountNav />
          </Suspense>
          {recent}
        </div>
        <p className="shrink-0 border-t border-border/60 px-5 py-3 text-[11px] leading-relaxed text-muted-foreground/80">
          캐릭터의 답변은 AI가 생성한 창작물입니다.
        </p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 대화방(chat-view.tsx의 data-chat-room)은 1024px 미만에서 이 바를 숨기고 대화방 머리 하나만 쓴다.
            --header-height 값은 그대로라 다른 화면의 높이 계산은 바뀌지 않는다. */}
        <header className="sticky top-0 z-30 flex h-[var(--header-height)] items-center gap-2 border-b border-border/60 bg-background/90 px-3 backdrop-blur-md max-lg:[body:has([data-chat-room])_&]:hidden sm:px-5 lg:px-8">
          <MobileNav recent={recent} badges={badges} />
          <Logo className="shrink-0 max-[420px]:[&>svg:last-child]:hidden lg:hidden" />
          <HeaderSearch className="hidden w-full max-w-sm lg:block" />
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5">
            <ThemeMenu />
            <Link
              href="/search"
              className="flex size-9 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
              aria-label="검색"
            >
              <Search className="size-5" />
            </Link>
            <Suspense fallback={<NotificationBellFallback />}>
              <NotificationBell />
            </Suspense>
            <Suspense fallback={<Skeleton className="h-9 w-28 rounded-full" />}>
              <HeaderAccount />
            </Suspense>
          </div>
        </header>
        <Suspense fallback={null}>
          <SuspendedBanner />
          <WithdrawalGate />
        </Suspense>
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          {children}
        </main>
        <FooterGate>
          <SiteFooter />
        </FooterGate>
        <BottomNav />
        <CookieConsent className="bottom-[calc(4.25rem+env(safe-area-inset-bottom))] lg:bottom-5" />
        <SessionKeepAlive />
      </div>
    </div>
  );
}
