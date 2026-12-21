import { Suspense } from "react";
import { genreMetadata } from "@/components/discover/genre-shelf";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { RankingView } from "@/components/discover/ranking-view";
import { RankBoardSkeleton } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const generateMetadata = () => genreMetadata("gl");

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
  const params = pickParams(await searchParams, ["period", "sort", "tag"]);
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
