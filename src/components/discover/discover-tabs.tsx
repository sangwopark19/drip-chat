import { Suspense } from "react";
import { connection } from "next/server";
import { ActiveTabList, TabList } from "@/components/discover/discover-tab-list";
import { pinnedTagOf } from "@/lib/discover";
import { getSetting } from "@/lib/settings";

/**
 * 탐색 탭. 운영자가 고정한 태그 탭(사이트 설정 pinnedTag)은 요청 때 읽어 맨 끝에 붙인다.
 * 그 전에는 고정 탭·활성 표시 없이 그린다 (usePathname도 Suspense 안에서만 읽는다).
 */
export function DiscoverTabs() {
  return (
    <Suspense fallback={<TabList pathname={null} pinnedTag={null} />}>
      <PinnedTabs />
    </Suspense>
  );
}

async function PinnedTabs() {
  await connection();
  const pinnedTag = pinnedTagOf(await getSetting("pinnedTag"));
  return <ActiveTabList pinnedTag={pinnedTag} />;
}
