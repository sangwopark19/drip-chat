import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Gem } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { EXCLUSIVE_LOCK_DAYS, STAR_NAME } from "@/lib/config";
import { EXCLUSIVE_BONUS_RATE, EXCLUSIVE_NEW_BONUS_RATE } from "@/lib/creator";
import { listCharacters, type CharacterSort } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "드립 온리" };

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };

export default function DripOnlyPage(props: PageProps<"/drip-only">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-5 sm:flex-row sm:items-center sm:gap-5 sm:p-6">
        <div className="bg-brand flex size-12 shrink-0 items-center justify-center rounded-2xl text-white">
          <Gem className="size-6" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-lg font-bold">드립 온리</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            크리에이터가 Drip Chat에서만 공개하기로 한 작품이에요. 다른 곳에서는 만날 수 없어요.
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground/80">
            드립 온리 작품은 크리에이터 등급별 배분율에 {Math.round(EXCLUSIVE_BONUS_RATE * 100)}%p(공개 후 30일은{" "}
            {Math.round((EXCLUSIVE_BONUS_RATE + EXCLUSIVE_NEW_BONUS_RATE) * 100)}%p)를 더해 {STAR_NAME}로 정산해 드려요. 한 번 켜면{" "}
            {EXCLUSIVE_LOCK_DAYS}일 동안 유지돼요.
          </p>
        </div>
        <Link
          href="/my/characters"
          className="shrink-0 self-start rounded-full border border-border/70 px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground sm:self-center"
        >
          내 캐릭터 관리
        </Link>
      </section>
      <Suspense fallback={<GridSkeleton />}>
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
    <div className="flex flex-col gap-4 pb-10">
      <FilterChips
        basePath="/drip-only"
        params={params}
        name="sort"
        options={[
          { value: "popular", label: "대화순" },
          { value: "likes", label: "좋아요순" },
          { value: "new", label: "최신순" },
        ]}
      />
      <CharacterGrid
        items={items}
        empty={<p className="py-20 text-center text-sm text-muted-foreground">아직 드립 온리 작품이 없어요. 곧 만나 보실 수 있어요.</p>}
      />
    </div>
  );
}
