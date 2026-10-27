import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { RankingView } from "@/components/discover/ranking-view";
import { GridSkeleton } from "@/components/discover/section";

export const metadata: Metadata = { title: "신작 랭킹" };

export default function NewPage(props: PageProps<"/new">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <NewRanking searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function NewRanking({ searchParams }: { searchParams: PageProps<"/new">["searchParams"] }) {
  const params = pickParams(await searchParams, ["period", "sort", "pairing"]);
  return <RankingView basePath="/new" params={params} newOnly defaultPeriod="week" />;
}
