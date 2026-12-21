import { Suspense } from "react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { CollectionList, genreMetadata } from "@/components/discover/genre-shelf";
import { CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const generateMetadata = () => genreMetadata("romance");

export default function RomancePage(props: PageProps<"/romance">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <TabHeader title="로맨스·로판" description="제작자가 로맨스나 로맨스판타지로 분류한 작품을 모았어요. 관계 장르를 따로 정하지 않은 작품도 만날 수 있어요." />
      <Suspense fallback={<CoverGridSkeleton />}>
        <CollectionList genre="romance" searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
