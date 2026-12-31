import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { FilterPanel, FilterPick } from "@/components/discover/filter-chips";
import { PAIRING_PICKS } from "@/components/discover/ranking-options";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, FilterRow } from "@/components/discover/tab-board";
import { pickParams, TODAY_NEW_HOURS } from "@/lib/discover";
import { rankCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "오늘 신작" };

/**
 * 오늘 신작: 최근 24시간 안에 공개된 작품을 같은 24시간의 대화순으로 보여 준다.
 * 신작(/new)은 공개 30일 안의 작품을 기간별로, 랭킹(/ranking)은 모든 작품을 기간별로 줄 세운다.
 */
export default function TodayNewPage(props: PageProps<"/today">) {
  return (
    <DiscoverPage>
      <Suspense fallback={<CoverGridSkeleton row />}>
        <TodayNewList searchParams={props.searchParams} />
      </Suspense>
    </DiscoverPage>
  );
}

async function TodayNewList({ searchParams }: { searchParams: PageProps<"/today">["searchParams"] }) {
  const params = pickParams(await searchParams, ["sort", "pairing"]);
  const sort = params.sort === "new" ? "new" : "chats";
  const items = await rankCharacters({
    viewer: await getCurrentUser(),
    hours: TODAY_NEW_HOURS,
    sort,
    publishedWithinHours: TODAY_NEW_HOURS,
    pairing: params.pairing,
    limit: 60,
  });
  return (
    <FilterPanel basePath="/today" params={params} className="flex flex-col gap-2">
      <FilterRow title="오늘 신작" note={`공개 ${TODAY_NEW_HOURS}시간 안 · ${sort === "new" ? "최근 공개순" : "대화순"}`}>
        <FilterPick label="정렬" name="sort" options={[{ value: "chats", label: "대화순" }, { value: "new", label: "최신순" }]} />
        <FilterPick label="관계" name="pairing" options={PAIRING_PICKS} />
      </FilterRow>
      {items.length ? <CoverGrid items={items} ranked={sort === "chats"} /> : (
        <EmptyWorks title="오늘 올라온 작품이 아직 없어요" action={{ href: "/new", label: "이번 달 신작 보기" }} />
      )}
    </FilterPanel>
  );
}
