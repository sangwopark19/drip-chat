import { Suspense } from "react";
import { genreMetadata } from "@/components/discover/genre-shelf";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { RankingView } from "@/components/discover/ranking-view";
import { RankBoardSkeleton } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const generateMetadata = () => genreMetadata("hl");

export default function HlPage(props: PageProps<"/hl">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <Suspense fallback={<RankBoardSkeleton />}>
        <HlRanking searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function HlRanking({ searchParams }: { searchParams: PageProps<"/hl">["searchParams"] }) {
  const params = pickParams(await searchParams, ["period", "sort", "tag"]);
  return (
    <RankingView
      basePath="/hl"
      params={params}
      newOnly={false}
      defaultPeriod="week"
      pairing="hl"
      heading={{ title: "HL", description: "남자와 여자, 설렘부터 집착까지 이어지는 이야기예요. BL·HL 모두 즐길 수 있는 캐릭터도 함께 보여요." }}
    />
  );
}
