import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { RankingView } from "@/components/discover/ranking-view";
import { RankBoardSkeleton } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "GL", description: "GL 캐릭터와 나누는 여자와 여자의 이야기" };

export default function GlPage(props: PageProps<"/gl">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <Suspense fallback={<RankBoardSkeleton />}>
        <GlRanking searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function GlRanking({ searchParams }: { searchParams: PageProps<"/gl">["searchParams"] }) {
  const params = pickParams(await searchParams, ["period", "sort"]);
  return (
    <RankingView
      basePath="/gl"
      params={params}
      newOnly={false}
      defaultPeriod="week"
      pairing="gl"
      heading={{ title: "GL", description: "여자와 여자, 서로에게 스며드는 이야기예요." }}
    />
  );
}
