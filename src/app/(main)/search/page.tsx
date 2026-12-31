import { Suspense } from "react";
import { SearchFieldForm } from "@/components/layout/header-search-field";
import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { after } from "next/server";
import { ChevronRight } from "lucide-react";
import { AvatarImg } from "@/components/common/avatar-img";
import { FilterPanel, FilterPick } from "@/components/discover/filter-chips";
import { RecentSearches, RememberSearch } from "@/components/discover/recent-searches";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, FilterRow } from "@/components/discover/tab-board";
import { CoverRow, SectionHead } from "@/components/home/home-sections";
import { CHIP_BOX, ChipPill } from "@/components/ui/chip";
import { compactNumber } from "@/lib/format";
import { listCharacters, popularTags, searchCreators, type CharacterSort, type CreatorSearchResult } from "@/lib/queries/characters";
import { popularWorks } from "@/lib/queries/discover-tabs";
import { getCurrentUser } from "@/lib/session";
import { logSearch, normalizeQuery, popularSearches } from "./search-log";

export const metadata: Metadata = { title: "검색" };

/*
 * 검색 화면. 입력 전에는 인기 작품 표지를 먼저 보이고, 그 아래에 인기 검색어와 태그를 둔다.
 * 데스크톱은 앱 틀 상단 검색창(components/layout/header-search.tsx) 하나로 검색하므로 화면 안 검색창은 좁은 화면에만 둔다.
 */

const MAX_QUERY_LENGTH = 50;

const SORTS: Record<string, CharacterSort> = { relevance: "relevance", chats: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "relevance", label: "정확도순" },
  { value: "chats", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <div className="catalog-width flex flex-col pt-3 pb-16">
      <Suspense fallback={<SearchSkeleton />}>
        <SearchResults searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function SearchResults({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  const sp = await searchParams;
  const q = normalizeQuery(sp.q).slice(0, MAX_QUERY_LENGTH);
  const sortKey = typeof sp.sort === "string" && sp.sort in SORTS ? sp.sort : "relevance";
  const viewer = await getCurrentUser();

  if (!q) {
    const [works, searches, tags] = await Promise.all([popularWorks(viewer), popularSearches(10), popularTags(24, viewer)]);
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col">
          <SearchForm q="" autoFocus />
          <h1 className="sr-only">검색</h1>
          <RecentSearches />
        </div>
        <CoverRow title="지금 인기" href="/ranking" items={works} priority />
        <Suggestions title="인기 검색어" items={searches.map(({ query }) => ({ label: query, href: `/search?q=${encodeURIComponent(query)}` }))} />
        <Suggestions title="인기 태그" items={tags.map(({ name }) => ({ label: "#" + name, href: `/tags/${encodeURIComponent(name)}` }))} />
      </div>
    );
  }

  const ip = ((await headers()).get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
  // 응답을 보낸 뒤 기록한다 (검색 속도에 영향 없음).
  after(() => logSearch(q, viewer?.id ?? null, ip));

  const [items, creators] = await Promise.all([
    listCharacters({ viewer, query: q, sort: SORTS[sortKey], limit: 60 }),
    searchCreators(q, viewer, 12),
  ]);
  const params: Record<string, string> = { q };
  if (sortKey !== "relevance") params.sort = sortKey;

  return (
    <FilterPanel basePath="/search" params={params} className="flex flex-col gap-2">
      <RememberSearch query={q} />
      <SearchForm q={q} />
      {items.length > 1 ? (
        <FilterRow title="검색 결과"><FilterPick label="정렬" name="sort" options={SORT_OPTIONS} /></FilterRow>
      ) : <h1 className="sr-only">검색 결과</h1>}
      {creators.length > 0 && <CreatorResults creators={creators} />}
      {items.length > 0 ? <CoverGrid items={items} />
        : <EmptyWorks title={creators.length ? "이름이 맞는 작품은 없어요" : "찾는 작품이 없어요"} action={{ href: "/tags", label: "태그로 찾기" }} />}
    </FilterPanel>
  );
}

/** 좁은 화면 검색창. 상단바에는 돋보기만 있어서 이 화면 맨 위에 둔다 (데스크톱은 상단바 검색창을 쓴다) */
function SearchForm({ q, autoFocus }: { q: string; autoFocus?: boolean }) {
  return <SearchFieldForm key={q} initial={q} autoFocus={autoFocus} className="lg:hidden" mobile />;
}

function Suggestions({ title, items }: { title: string; items: { label: string; href: string }[] }) {
  if (!items.length) return null;
  return (
    <section aria-label={title}>
      <SectionHead title={title} />
      <ul className="flex flex-wrap gap-x-2">
        {items.map(({ label, href }) => (
          <li key={href} className="flex max-w-full">
            <Link href={href} prefetch={false} className={CHIP_BOX}><ChipPill className="max-w-[80vw] truncate">{label}</ChipPill></Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 제작자 결과. 누르면 제작자 페이지 */
function CreatorResults({ creators }: { creators: CreatorSearchResult[] }) {
  return (
    <section aria-label="제작자" className="pb-3">
      <SectionHead title="제작자" />
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 lg:gap-3">
        {creators.map((c) => (
          <li key={c.id} className="min-w-0">
            <Link href={`/creator/${c.id}`} prefetch={false} className="group flex items-center gap-3 rounded-card border bg-card p-3 hover:border-primary/50">
              <AvatarImg src={c.image} name={c.name} className="size-11" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body font-semibold group-hover:text-primary">{c.name}</span>
                <span className="truncate text-label text-muted-foreground">
                  캐릭터 {c.characterCount} · 팔로워 {compactNumber(c.followerCount)}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-subtle" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SearchSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <div className="h-12 w-full animate-pulse rounded-full bg-muted lg:hidden" />
      <CoverGridSkeleton row />
    </div>
  );
}
