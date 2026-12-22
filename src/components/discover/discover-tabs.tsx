import { Suspense } from "react";
import { connection } from "next/server";
import { ActiveTabList, TabList } from "@/components/discover/discover-tab-list";
import { pinnedTagOf } from "@/lib/discover";
import { discoverTabsMemo } from "@/lib/settings";

/**
 * 탐색 탭. 운영자가 고정한 태그 탭(사이트 설정 pinnedTag)과 성인 탭(adultContentVisible)은 요청 때 읽어 맨 끝에 붙인다.
 * 그 전에는 고정 탭·성인 탭·활성 표시 없이 그린다 (usePathname도 Suspense 안에서만 읽는다).
 */
export function DiscoverTabs() {
  return (
    <div className="flex min-w-0 w-full border-b border-border/70">
      <Suspense fallback={<TabList pathname={null} pinnedTag={null} />}>
        <PinnedTabs />
      </Suspense>
    </div>
  );
}

async function PinnedTabs() {
  await connection();
  const settings = await discoverTabsMemo.get();
  return <ActiveTabList pinnedTag={pinnedTagOf(settings.pinnedTag)} adult={settings.adultContentVisible} />;
}
