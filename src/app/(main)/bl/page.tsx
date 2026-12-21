import { Suspense } from "react";
import { genreMetadata } from "@/components/discover/genre-shelf";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { RankingView } from "@/components/discover/ranking-view";
import { RankBoardSkeleton } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const generateMetadata = () => genreMetadata("bl");

export default function BlPage(props: PageProps<"/bl">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <Suspense fallback={<RankBoardSkeleton />}>
        <BlRanking searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function BlRanking({ searchParams }: { searchParams: PageProps<"/bl">["searchParams"] }) {
  const params = pickParams(await searchParams, ["period", "sort", "tag"]);
  return (
    <RankingView
      basePath="/bl"
      params={params}
      newOnly={false}
      defaultPeriod="week"
      pairing="bl"
      heading={{ title: "BL", description: "남자와 남자, 서로에게 빠져드는 이야기예요. BL·HL 모두 즐길 수 있는 캐릭터도 함께 보여요." }}
    />
  );
}
