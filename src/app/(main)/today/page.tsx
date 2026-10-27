import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, EmptyState, GridSkeleton } from "@/components/discover/section";
import { Button } from "@/components/ui/button";
import { TODAY_NEW_HOURS } from "@/lib/discover";
import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import { NEW_CHARACTER_DAYS, rankCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "오늘 신작" };

/**
 * 오늘 신작: 최근 24시간 안에 공개된 작품을 같은 24시간의 대화량순으로 보여 준다.
 * 신작 랭킹(/new)은 공개 30일 안의 작품을 기간별로, 랭킹(/ranking)은 모든 작품을 기간별로 줄 세운다.
 */
export default function TodayNewPage(props: PageProps<"/today">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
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

  return (
    <div className="flex flex-col gap-5 pb-10">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-bold">오늘 신작</h1>
          <p className="text-xs text-muted-foreground">최근 {TODAY_NEW_HOURS}시간 안에 공개된 캐릭터를 같은 기간 대화가 많은 순으로 모았어요</p>
        </div>
        <FilterChips
          basePath="/today"
          params={params}
          name="sort"
          options={[
            { value: "chats", label: "대화량순" },
            { value: "new", label: "최신순" },
          ]}
        />
        <FilterChips basePath="/today" params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
      </div>
      <CharacterGrid
        items={items}
        ranked={sort === "chats"}
        empty={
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
        }
      />
    </div>
  );
}
