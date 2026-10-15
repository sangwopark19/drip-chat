import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { rankCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "랭킹" };

const PERIODS: Record<string, number | null> = { day: 1, week: 7, month: 30, all: null };

export default function RankingPage(props: PageProps<"/ranking">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <Ranking searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function Ranking({ searchParams }: { searchParams: PageProps<"/ranking">["searchParams"] }) {
  const params = pickParams(await searchParams, ["period", "type", "gender"]);
  const period = params.period ?? "week";
  const viewer = await getCurrentUser();
  const items = await rankCharacters({
    viewer,
    days: period in PERIODS ? PERIODS[period] : 7,
    newOnly: params.type === "new",
    gender: params.gender,
  });
  return (
    <div className="flex flex-col gap-5 pb-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-bold">{params.type === "new" ? "신작 랭킹" : "캐릭터 랭킹"}</h1>
        <FilterChips
          basePath="/ranking"
          params={params}
          name="type"
          options={[
            { value: "all", label: "전체" },
            { value: "new", label: "신작 (30일)" },
          ]}
        />
        <FilterChips
          basePath="/ranking"
          params={params}
          name="period"
          options={[
            { value: "week", label: "주간" },
            { value: "day", label: "일간" },
            { value: "month", label: "월간" },
            { value: "all", label: "누적" },
          ]}
        />
        <FilterChips
          basePath="/ranking"
          params={params}
          name="gender"
          options={[
            { value: "all", label: "전체" },
            { value: "female", label: "여성향" },
            { value: "male", label: "남성향" },
          ]}
        />
      </div>
      <CharacterGrid items={items} ranked />
    </div>
  );
}
