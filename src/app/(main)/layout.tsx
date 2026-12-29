import { Suspense } from "react";
import { PosterStorage } from "@/components/character/poster-image";
import { uploadPrefix } from "@/lib/poster-thumbnail";
import { Search } from "lucide-react";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { Logo } from "@/components/brand/logo";
import { DevNoteNavBadge } from "@/components/dev-notes/dev-note-nav-badge";
import { SiteFooter } from "@/components/legal/site-footer";
import { BottomNav, PrimaryNav } from "@/components/layout/bottom-nav";
import { FooterGate } from "@/components/layout/footer-gate";
import { SessionKeepAlive } from "@/components/layout/session-keep-alive";
import { HeaderAccount } from "@/components/layout/header-account";
import { HeaderSearch } from "@/components/layout/header-search";
import { IntentLink } from "@/components/layout/intent-link";
import { MobileNav } from "@/components/layout/mobile-nav";
import { RecentChats } from "@/components/layout/recent-chats";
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
      {/* 키보드 사용자가 주 메뉴를 건너뛰고 본문으로 갈 수 있게 한다 */}
      <a
        href="#main"
        className="sr-only rounded-lg bg-background px-4 py-2 text-sm font-semibold shadow-md ring-2 ring-ring focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50"
      >
        본문으로 건너뛰기
      </a>
      <div className="flex min-w-0 flex-1 flex-col">
        <header data-app-header className="@container/appbar sticky top-0 z-30 border-b border-border/60 bg-background">
          <div className="catalog-width flex h-[calc(var(--header-height)-1px)] items-center gap-1 lg:gap-3">
            <MobileNav recent={recent} badges={badges} />
            <Logo className="shrink-0 gap-1.5 @max-[23.75rem]/appbar:[&>svg:last-child]:hidden max-lg:[&>svg:first-child]:size-[20px] max-lg:[&>svg:last-child]:h-[14px] lg:@max-[58rem]/appbar:[&>svg:last-child]:hidden" />
            <PrimaryNav />
            <HeaderSearch className="ml-auto hidden min-w-0 max-w-[17.5rem] flex-1 lg:block" />
            <div className="ml-auto flex min-w-0 items-center gap-0.5 lg:ml-0 lg:shrink-0 lg:gap-1">
              <div className="hidden sm:block"><ThemeMenu /></div>
              <IntentLink href="/search" className="flex size-[40px] shrink-0 items-center justify-center rounded-full hover:bg-accent lg:hidden" aria-label="검색">
                <Search className="size-[20px]" />
              </IntentLink>
              <Suspense fallback={<NotificationBellFallback />}>
                <NotificationBell />
              </Suspense>
              <Suspense fallback={<Skeleton className="h-9 w-14 rounded-full" />}>
                <HeaderAccount />
              </Suspense>
            </div>
          </div>
        </header>
        <Suspense fallback={null}>
          <SuspendedBanner />
          <WithdrawalGate />
        </Suspense>
        <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 scroll-mt-[var(--header-height)] flex-col outline-none">
          <PosterStorage prefix={uploadPrefix()}>{children}</PosterStorage>
        </main>
        <FooterGate>
          <SiteFooter />
        </FooterGate>
        <BottomNav />
        <SessionKeepAlive />
      </div>
    </div>
  );
}
