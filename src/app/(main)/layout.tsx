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
import { HeaderAccount } from "@/components/layout/header-account";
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
      <aside className="sticky top-0 hidden h-dvh w-[var(--sidebar-width)] shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-3 lg:flex">
        <div className="px-1 pb-5 pt-2">
          <Logo />
        </div>
        <SidebarNav badges={badges} />
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto scrollbar-none">{recent}</div>
        <p className="px-2 pt-3 text-[11px] leading-relaxed text-muted-foreground/70">
          캐릭터의 답변은 AI가 생성한 창작물입니다.
        </p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[var(--header-height)] items-center gap-2 border-b border-border/60 bg-background/85 px-3 backdrop-blur-md sm:px-5">
          <MobileNav recent={recent} badges={badges} />
          <Logo className="shrink-0 max-[420px]:[&>svg:last-child]:hidden lg:hidden" />
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5">
            <ThemeMenu />
            <Link
              href="/search"
              className="flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
              aria-label="검색"
            >
              <Search className="size-5" />
            </Link>
            <Suspense fallback={<NotificationBellFallback />}>
              <NotificationBell />
            </Suspense>
            <Suspense fallback={<Skeleton className="h-8 w-28 rounded-full" />}>
              <HeaderAccount />
            </Suspense>
          </div>
        </header>
        <Suspense fallback={null}>
          <SuspendedBanner />
          <WithdrawalGate />
        </Suspense>
        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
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
