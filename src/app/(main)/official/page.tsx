import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "공식 캐릭터" };

export default function OfficialPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6")}>
      <DiscoverTabs />
      <TabHeader title="아른 공식 캐릭터" description="운영팀이 직접 만들고 다듬은 캐릭터예요." />
      <Suspense fallback={<CoverGridSkeleton />}>
        <OfficialList />
      </Suspense>
    </div>
  );
}

async function OfficialList() {
  const items = await listCharacters({ viewer: await getCurrentUser(), officialOnly: true, sort: "popular", limit: 60 });
  if (!items.length) return <EmptyState title="조건에 맞는 캐릭터가 없어요" />;
  return (
    <div className="pb-10">
      <CoverGrid items={items} />
    </div>
  );
}
