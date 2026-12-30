import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { ActiveTabList, PendingTabList } from "@/components/discover/discover-tab-list";
import { pinnedTagOf } from "@/lib/discover";
import { tabCounts } from "@/lib/queries/discover-tabs";
import { getCurrentUser } from "@/lib/session";
import { discoverTabsMemo } from "@/lib/settings";

/** 탐색 화면의 공통 틀. 탭 한 줄과 고르기 한 줄 바로 아래에서 작품이 시작하게 위쪽 여백을 두지 않는다 */
export function DiscoverPage({ children }: { children: ReactNode }) {
  return (
    <div className="catalog-width flex flex-col gap-1 pb-16">
      <div className="flex min-w-0 w-full border-b">
        <Suspense fallback={<PendingTabList />}>
          <Tabs />
        </Suspense>
      </div>
      {children}
    </div>
  );
}

/**
 * 탐색 탭. 운영자가 고정한 태그 탭(사이트 설정 pinnedTag)과 성인 탭(adultContentVisible)은 요청 때 읽어 맨 끝에 붙이고,
 * 볼 작품이 적은 탭은 뺀다. 설정과 작품 수는 인스턴스가 기억한 값이라 비회원 요청은 DB를 읽지 않는다.
 */
async function Tabs() {
  await connection();
  const viewer = await getCurrentUser();
  const [settings, counts] = await Promise.all([discoverTabsMemo.get(), tabCounts(viewer)]);
  return <ActiveTabList pinnedTag={pinnedTagOf(settings.pinnedTag)} adult={settings.adultContentVisible} counts={counts} />;
}
