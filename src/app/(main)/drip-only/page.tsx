import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Gem } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { EXCLUSIVE_LOCK_DAYS, STAR_NAME } from "@/lib/config";
import { EXCLUSIVE_BONUS_RATE, EXCLUSIVE_NEW_BONUS_RATE } from "@/lib/creator";
import { homeSerif } from "@/lib/fonts";
import { listCharacters, type CharacterSort } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "아른 온리" };

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };

export default function DripOnlyPage(props: PageProps<"/drip-only">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6")}>
      <DiscoverTabs />
      <section className="flex flex-col gap-3 rounded-3xl border border-border/60 bg-card p-5 shadow-[0_2px_12px_rgb(0_0_0/0.04)] sm:flex-row sm:items-center sm:gap-5 sm:p-6 lg:p-7">
        <div className="bg-brand flex size-12 shrink-0 items-center justify-center rounded-2xl text-white">
          <Gem className="size-6" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-xl font-bold tracking-tight lg:text-[26px]">아른 온리</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            제작자가 아른에서만 공개하기로 한 작품이에요. 다른 곳에서는 만날 수 없어요.
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground/80">
            아른 온리 작품은 제작자 등급별 배분율에 {Math.round(EXCLUSIVE_BONUS_RATE * 100)}%p(전체 공개 후 30일은{" "}
            {Math.round((EXCLUSIVE_BONUS_RATE + EXCLUSIVE_NEW_BONUS_RATE) * 100)}%p)를 더해 {STAR_NAME}으로 정산해 드려요. 한 번 켜면{" "}
            {EXCLUSIVE_LOCK_DAYS}일 동안 유지돼요.
          </p>
        </div>
        <Link
          href="/my/characters"
          className="shrink-0 self-start rounded-full border border-border/70 bg-card px-4 py-2 text-xs font-medium text-muted-foreground shadow-sm transition hover:text-foreground sm:self-center"
        >
          내 캐릭터 관리
        </Link>
      </section>
      <Suspense fallback={<CoverGridSkeleton />}>
        <DripOnlyList searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function DripOnlyList({ searchParams }: { searchParams: PageProps<"/drip-only">["searchParams"] }) {
  const params = pickParams(await searchParams, ["sort"]);
  const sort = SORTS[params.sort ?? ""] ?? "popular";
  const items = await listCharacters({ viewer: await getCurrentUser(), exclusiveOnly: true, sort, limit: 60 });
  return (
    <div className="flex flex-col gap-5 pb-10 lg:gap-6">
      <FilterChips
        variant="segmented"
        label="정렬"
        basePath="/drip-only"
        params={params}
        name="sort"
        options={[
          { value: "popular", label: "대화순" },
          { value: "likes", label: "좋아요순" },
          { value: "new", label: "최신순" },
        ]}
      />
      {items.length ? <CoverGrid items={items} /> : <EmptyState title="아직 아른 온리 작품이 없어요" description="곧 만나 보실 수 있어요." />}
    </div>
  );
}
