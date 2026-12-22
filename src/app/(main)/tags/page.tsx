import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { X } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips } from "@/components/discover/filter-chips";
import { SearchSection } from "@/components/discover/search-section";
import { CoverGrid, TabHeader } from "@/components/discover/tab-board";
import { CARD } from "@/components/home/home-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_SELECTED_TAGS, parseSelectedTags, tagsHref } from "@/lib/discover";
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
  const { primary, popular } = viewer ? await explorerTags(viewer) : await guestTags();
  const list = { tagsAll: selected, sort: SORTS[sortKey], limit: 60 };
  const items = !selected.length ? null : viewer ? await listCharacters({ viewer, ...list }) : await guestTagWorks(list.tagsAll, list.sort, list.limit);

  const toggle = (name: string) => {
    const next = selected.includes(name) ? selected.filter((t) => t !== name) : [...selected, name].slice(-MAX_SELECTED_TAGS);
    return tagsHref(next, sortKey);
  };
  const counts = new Map(popular.map((t) => [t.name, t.count]));
  const others = popular.filter((t) => !primary.some((p) => p.name === t.name));

  return (
    <div className="flex flex-col gap-8 pb-10 lg:gap-10">
      <TabHeader title="태그로 찾기" description={`태그를 여러 개 고르면 모두 가진 캐릭터만 보여 드려요. (최대 ${MAX_SELECTED_TAGS}개)`} />

      {primary.length > 0 && (
        <SearchSection title="대표 태그">
          <div className="flex flex-wrap gap-2">
            {primary.map((t) => (
              <TagChip key={t.name} name={t.name} href={toggle(t.name)} active={selected.includes(t.name)} count={counts.get(t.name)} primary />
            ))}
          </div>
        </SearchSection>
      )}

      {items && (
        <section className="flex flex-col gap-4 lg:gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-1 text-base font-bold tracking-tight lg:text-xl">선택한 태그</h2>
            {selected.map((t) => (
              <Link
                key={t}
                href={toggle(t)}
                rel="nofollow"
                className="flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary transition hover:bg-primary/15"
                aria-label={`${t} 선택 해제`}
              >
                #{t}
                <X className="size-3.5" />
              </Link>
            ))}
            <Link href="/tags" className="ml-auto text-xs text-muted-foreground hover:text-foreground lg:text-sm">
              모두 해제
            </Link>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              캐릭터 {items.length}
              {items.length >= 60 ? "+" : ""}개
            </p>
            <FilterChips
              variant="segmented"
              label="정렬"
              basePath="/tags"
              params={{ selected: selected.join(","), ...(sortKey !== "popular" ? { sort: sortKey } : {}) }}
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
              <TagChip key={t.name} name={t.name} href={toggle(t.name)} active={selected.includes(t.name)} count={t.count} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground/80">아직 태그가 없어요.</p>
        )}
      </SearchSection>
    </div>
  );
}

/** 태그 켜고 끄기 칩. 누르면 다른 조합 주소로 가므로 크롤러가 따라가지 않게 nofollow를 단다 (lib/discover.ts tagsHref). */
function TagChip({
  name,
  href,
  active,
  count,
  primary,
}: {
  name: string;
  href: string;
  active: boolean;
  count?: number;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      rel="nofollow"
      scroll={false}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3.5 py-1.5 text-sm transition",
        primary && "font-medium",
        active
          ? "border-primary/60 bg-primary/10 text-primary"
          : "border-border/70 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.03)] hover:border-primary/40 hover:text-primary",
      )}
    >
      #{name}
      {count !== undefined && <span className={cn("ml-1 text-xs", active ? "text-primary/70" : "text-muted-foreground")}>{count}</span>}
    </Link>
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
