import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { RankingView } from "@/components/discover/ranking-view";
import { RankBoardSkeleton } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "랭킹" };

export default function RankingPage(props: PageProps<"/ranking">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6")}>
      <DiscoverTabs />
      <Suspense fallback={<RankBoardSkeleton />}>
        <Ranking searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Ranking({ searchParams }: { searchParams: PageProps<"/ranking">["searchParams"] }) {
  const params = pickParams(await searchParams, ["period", "sort", "pairing", "type"]);
  // 예전 링크(/ranking?type=new)는 신작 랭킹으로 보여 준다.
  const newOnly = params.type === "new";
  return <RankingView basePath="/ranking" params={params} newOnly={newOnly} defaultPeriod="realtime" />;
}
