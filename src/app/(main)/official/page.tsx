import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { CoverRow } from "@/components/home/home-sections";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "공식 캐릭터" };

export default function OfficialPage() {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <TabHeader title="아른 공식 캐릭터" description="운영팀이 직접 만들고 다듬은 캐릭터예요." />
      <Suspense fallback={<CoverGridSkeleton />}>
        <OfficialList />
      </Suspense>
    </div>
  );
}

async function OfficialList() {
  const viewer = await getCurrentUser();
  const items = await listCharacters({ viewer, officialOnly: true, sort: "popular", limit: 60 });
  if (!items.length) {
    const exclusive = await listCharacters({ viewer, exclusiveOnly: true, limit: 6 });
    const alternatives = exclusive.length ? exclusive : await listCharacters({ viewer, sort: "new", limit: 6 });
    return (
      <>
        <p className="text-sm text-muted-foreground">지금 볼 수 있는 공식 캐릭터가 없어요.</p>
        {alternatives.length ? (
          <CoverRow title={exclusive.length ? "제작자의 아른 온리 작품" : "제작자의 새 작품"} items={alternatives}
            href={exclusive.length ? "/drip-only" : "/ranking?sort=new"} />
        ) : <EmptyState title="다음 공개작을 기다려 주세요" />}
      </>
    );
  }
  return (
    <div className="pb-10">
      <CoverGrid items={items} />
    </div>
  );
}
