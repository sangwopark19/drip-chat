import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, FilterPanel, SelectedTags, TagChip } from "@/components/discover/filter-chips";
import { SearchSection } from "@/components/discover/search-section";
import { CoverGrid, TabHeader } from "@/components/discover/tab-board";
import { CARD } from "@/components/home/home-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_SELECTED_TAGS, parseSelectedTags } from "@/lib/discover";
import { homeSerif } from "@/lib/fonts";
import { explorerTags, listCharacters, type CharacterSort } from "@/lib/queries/characters";
import { guestTags, guestTagWorks } from "@/lib/queries/guest-tags";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "태그" };

/*
 * 태그로 찾기. 탐색 탭 머리 아래에 대표 태그 → (고른 태그와 결과) → 인기 태그 순서로 두고,
 * 묶음 제목은 검색·홈 화면처럼 고딕(SearchSection), 결과는 탐색 탭의 표지 격자를 쓴다.
 * 태그 조합 주소(/tags?selected=…)로 가는 링크에는 모두 rel="nofollow"를 단다 (lib/discover.ts tagsHref, app/robots.ts).
 */

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "popular", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function TagsPage(props: PageProps<"/tags">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <Suspense fallback={<TagsSkeleton />}>
        <TagExplorer searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function TagExplorer({ searchParams }: { searchParams: PageProps<"/tags">["searchParams"] }) {
  const sp = await searchParams;
  const selected = parseSelectedTags(sp.selected);
  const sortKey = typeof sp.sort === "string" && sp.sort in SORTS ? sp.sort : "popular";
  const viewer = await getCurrentUser();

  // 조합 주소로 몰리는 자동 수집기는 모두 비회원이다. 비회원은 인스턴스가 기억한 값만 써서 DB 연결을 쓰지 않는다 (lib/queries/guest-tags.ts).
  const list = { tagsAll: selected, sort: SORTS[sortKey], limit: 60 };
  const [{ primary, popular }, items] = await Promise.all([
    viewer ? explorerTags(viewer) : guestTags(),
    !selected.length ? null : viewer ? listCharacters({ viewer, ...list }) : guestTagWorks(list.tagsAll, list.sort, list.limit),
  ]);

  const params = { ...(selected.length && { selected: selected.join(",") }), ...(sortKey !== "popular" && { sort: sortKey }) };
  const counts = new Map(popular.map((t) => [t.name, t.count]));
  const others = popular.filter((t) => !primary.some((p) => p.name === t.name));

  return (
    <FilterPanel basePath="/tags" params={params} className="flex flex-col gap-8 pb-10 lg:gap-10">
      <TabHeader title="태그로 찾기" description={`태그를 여러 개 고르면 모두 가진 캐릭터만 보여 드려요. (최대 ${MAX_SELECTED_TAGS}개)`} />

      {primary.length > 0 && (
        <SearchSection title="대표 태그">
          <div className="flex flex-wrap gap-2">
            {primary.map((t) => (
              <TagChip key={t.name} name={t.name} count={counts.get(t.name)} primary />
            ))}
          </div>
        </SearchSection>
      )}

      {items && (
        <section className="flex flex-col gap-4 lg:gap-5">
          <SelectedTags />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              캐릭터 {items.length}
              {items.length >= 60 ? "+" : ""}개
            </p>
            <FilterChips
              label="정렬"
              name="sort"
              options={SORT_OPTIONS}
              rel="nofollow"
            />
          </div>
          {items.length ? (
            <CoverGrid items={items} />
          ) : (
            <p className={cn("rounded-3xl px-6 py-14 text-center text-sm text-muted-foreground", CARD)}>
              고른 태그를 모두 가진 캐릭터가 없어요. 태그를 하나씩 빼 보세요.
            </p>
          )}
        </section>
      )}

      <SearchSection title="인기 태그">
        {others.length ? (
          <div className="flex flex-wrap gap-2">
            {others.map((t) => (
              <TagChip key={t.name} name={t.name} count={t.count} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground/80">아직 태그가 없어요.</p>
        )}
      </SearchSection>
    </FilterPanel>
  );
}

function TagsSkeleton() {
  return (
    <div className="flex flex-col gap-8 lg:gap-10">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-32 lg:h-8" />
        <Skeleton className="h-3.5 w-72 max-w-full" />
      </div>
      {[12, 24].map((n) => (
        <div key={n} className="flex flex-col gap-3 lg:gap-4">
          <Skeleton className="h-6 w-24" />
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: n }, (_, i) => (
              <Skeleton key={i} className={cn("h-9 rounded-full", i % 3 === 0 ? "w-24" : i % 3 === 1 ? "w-20" : "w-16")} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
