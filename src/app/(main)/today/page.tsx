import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, RankBoard, RankBoardSkeleton, TabHeader } from "@/components/discover/tab-board";
import { Button } from "@/components/ui/button";
import { TODAY_NEW_HOURS } from "@/lib/discover";
import { homeSerif } from "@/lib/fonts";
import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import { NEW_CHARACTER_DAYS, rankCharacters } from "@/lib/queries/characters";
import { withOpeningLines } from "@/lib/queries/home";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "오늘 신작" };

/**
 * 오늘 신작: 최근 24시간 안에 공개된 작품을 같은 24시간의 대화량순으로 보여 준다.
 * 신작 랭킹(/new)은 공개 30일 안의 작품을 기간별로, 랭킹(/ranking)은 모든 작품을 기간별로 줄 세운다.
 */
export default function TodayNewPage(props: PageProps<"/today">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6")}>
      <DiscoverTabs />
      <Suspense fallback={<RankBoardSkeleton />}>
        <TodayNewList searchParams={props.searchParams} />
      </Suspense>
    </div>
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

  // 대화량순은 순위 목록이라 소개 글 대신 대사 한 줄을 보여 준다
  const quoted = sort === "chats" && items.length ? await withOpeningLines(items) : null;

  return (
    <div className="flex flex-col gap-6 pb-10 lg:gap-8">
      <TabHeader title="오늘 신작" description={`최근 ${TODAY_NEW_HOURS}시간 안에 공개된 캐릭터를 같은 기간 대화가 많은 순으로 모았어요`}>
        <FilterChips
          variant="segmented"
          label="정렬"
          basePath="/today"
          params={params}
          name="sort"
          options={[
            { value: "chats", label: "대화량순" },
            { value: "new", label: "최신순" },
          ]}
        />
        <FilterChips variant="segmented" label="관계 장르" basePath="/today" params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
      </TabHeader>
      {!items.length ? (
        <EmptyState
          icon={<Sparkles className="size-5" />}
          title={`최근 ${TODAY_NEW_HOURS}시간 안에 공개된 캐릭터가 아직 없어요`}
          description={`공개 ${NEW_CHARACTER_DAYS}일 안의 신작은 신작 랭킹에서 볼 수 있어요.`}
          action={
            <Button asChild className="bg-brand mt-1 h-10 rounded-full px-5 text-white">
              <Link href="/new">신작 랭킹 보기</Link>
            </Button>
          }
        />
      ) : quoted ? (
        <RankBoard items={quoted} extras={{ creator: true }} />
      ) : (
        <CoverGrid items={items} />
      )}
    </div>
  );
}
