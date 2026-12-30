import { Suspense } from "react";
import { PosterStorage } from "@/components/character/poster-image";
import { uploadPrefix } from "@/lib/poster-thumbnail";
import { Search } from "lucide-react";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { Logo } from "@/components/brand/logo";
import { WelcomeToast } from "@/components/auth/welcome";
import { SiteFooter } from "@/components/legal/site-footer";
import { BottomNav } from "@/components/layout/bottom-nav";
import { FooterGate } from "@/components/layout/footer-gate";
import { SessionKeepAlive } from "@/components/layout/session-keep-alive";
import { HeaderAccount } from "@/components/layout/header-account";
import { HeaderSearch } from "@/components/layout/header-search";
import { IntentLink } from "@/components/layout/intent-link";
import { SideNav } from "@/components/layout/side-nav";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { SuspendedBanner } from "@/components/settings/suspended-banner";
import { WithdrawalGate } from "@/components/settings/withdrawal-gate";
import { Skeleton } from "@/components/ui/skeleton";

/*
 * 앱 틀. 1024px 미만은 상단 한 줄(로고·검색·로그인 또는 알림과 크라운)과 떠 있는 하단 메뉴,
 * 그 이상은 왼쪽 메뉴와 상단 검색창을 둔다. 높이와 폭은 globals.css의 --header-height, --bottom-nav, --sidebar-width다.
 */
export default function MainLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh">
      {/* 키보드 사용자가 주 메뉴를 건너뛰고 본문으로 갈 수 있게 한다 */}
      <a
        href="#main"
        className="sr-only rounded-full bg-background px-4 py-2 text-sm font-semibold shadow-md ring-2 ring-ring focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50"
      >
        본문으로 건너뛰기
      </a>
      <SideNav />
      <div className="flex min-w-0 flex-1 flex-col">
        <header data-app-header className="@container/appbar sticky top-0 z-30 bg-background/90 backdrop-blur-[14px]">
          <div className="flex h-[var(--header-height)] items-center gap-1 pr-2 pl-[var(--bar-gutter,var(--catalog-gutter))] lg:gap-2 lg:pr-[var(--catalog-gutter)]">
            <Logo className="shrink-0 lg:hidden" />
            <HeaderSearch className="hidden w-[21.25rem] min-w-0 lg:block" />
            <div className="ml-auto flex min-w-0 items-center lg:gap-1">
              <div className="hidden lg:block"><ThemeMenu /></div>
              <IntentLink href="/search" className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent focus-visible:-outline-offset-2 lg:hidden" aria-label="검색">
                <Search aria-hidden className="size-[22px]" strokeWidth={1.9} />
              </IntentLink>
              <Suspense fallback={null}>
                <NotificationBell />
              </Suspense>
              <Suspense fallback={<Skeleton className="mx-1 h-9 w-16 rounded-full" />}>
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
        <WelcomeToast />
      </div>
    </div>
  );
}
