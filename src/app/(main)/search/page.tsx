import { Suspense } from "react";
import Form from "next/form";
import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { after } from "next/server";
import { ChevronRight, Search, Sparkles } from "lucide-react";
import { AvatarImg } from "@/components/common/avatar-img";
import { FilterChips } from "@/components/discover/filter-chips";
import { RecentSearches, RememberSearch } from "@/components/discover/recent-searches";
import { SearchSection } from "@/components/discover/search-section";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { RankNumber } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { compactNumber } from "@/lib/format";
import { homeSerif } from "@/lib/fonts";
import { listCharacters, popularTags, searchCreators, type CharacterSort, type CreatorSearchResult } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { logSearch, normalizeQuery, POPULAR_SEARCH_DAYS, popularSearches } from "./search-log";

export const metadata: Metadata = { title: "검색" };

/*
 * 검색 화면. 홈·탐색 탭과 같은 결로 제목은 명조, 인기 검색어는 랭킹처럼 명조 순위 숫자, 캐릭터 결과는 탐색 탭의 표지 격자를 쓴다.
 * 데스크톱은 앱 틀 상단 검색창(components/layout/header-search.tsx) 하나로 검색하므로 화면 안 검색창은 좁은 화면에만 둔다.
 */

const MAX_QUERY_LENGTH = 50;
/** 캐릭터 결과 최대 개수 (이만큼 나오면 개수에 +를 붙인다) */
const RESULT_LIMIT = 60;

const SORTS: Record<string, CharacterSort> = { relevance: "relevance", chats: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "relevance", label: "정확도순" },
  { value: "chats", label: "대화량순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 lg:py-8")}>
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
    const [popular, tags] = await Promise.all([popularSearches(10), popularTags(24, viewer)]);
    return (
      <div className="flex flex-col gap-8 pb-10 lg:gap-10">
        <SearchForm q="" autoFocus />
        <h1 className="sr-only font-serif font-bold tracking-tight lg:not-sr-only lg:text-[28px]">검색</h1>
        <RecentSearches />
        <PopularSearches items={popular} />
        {tags.length > 0 && (
          <SearchSection title="인기 태그">
            {/* 태그로 찾기(/tags)의 태그 칩과 같은 알약 모양 */}
            <ul className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <li key={t.name}>
                  <Link
                    href={`/tags/${encodeURIComponent(t.name)}`}
                    className="block rounded-full border border-border/70 bg-card px-3.5 py-1.5 text-sm shadow-[0_1px_2px_rgb(0_0_0/0.03)] transition hover:border-primary/40 hover:text-primary"
                  >
                    #{t.name}
                  </Link>
                </li>
              ))}
            </ul>
          </SearchSection>
        )}
      </div>
    );
  }

  const ip = ((await headers()).get("x-forwarded-for") ?? "").split(",")[0]?.trim() || null;
  // 응답을 보낸 뒤 기록한다 (검색 속도에 영향 없음).
  after(() => logSearch(q, viewer?.id ?? null, ip));

  const [items, creators] = await Promise.all([
    listCharacters({ viewer, query: q, sort: SORTS[sortKey], limit: RESULT_LIMIT }),
    searchCreators(q, viewer, 12),
  ]);
  const params: Record<string, string> = { q };
  if (sortKey !== "relevance") params.sort = sortKey;

  return (
    <div className="flex flex-col gap-6 pb-10 lg:gap-9">
      <RememberSearch query={q} />
      <SearchForm q={q} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <h1 className="min-w-0 break-words font-serif text-[22px] font-bold leading-snug tracking-tight lg:text-[28px]">
          <span className="text-primary">&lsquo;{q}&rsquo;</span> 검색 결과
        </h1>
        {items.length > 1 && (
          <FilterChips variant="segmented" label="정렬" basePath="/search" params={params} name="sort" options={SORT_OPTIONS} />
        )}
      </div>
      {creators.length > 0 && <CreatorResults creators={creators} />}
      {items.length > 0 ? (
        <SearchSection title="캐릭터" count={`${items.length}${items.length >= RESULT_LIMIT ? "+" : ""}`}>
          <CoverGrid items={items} />
        </SearchSection>
      ) : creators.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          &lsquo;{q}&rsquo;에 맞는 캐릭터는 없어요. 제작자 페이지에서 작품을 둘러보세요.
        </p>
      ) : (
        <EmptyState
          icon={<Sparkles className="size-5" />}
          title={`'${q}'에 맞는 캐릭터를 찾지 못했어요`}
          description="다른 검색어로 찾아보거나, 원하는 캐릭터를 직접 만들어 보세요."
          action={
            <Button asChild className="bg-brand mt-1 h-10 rounded-full px-5 text-white">
              <Link href="/character/new">직접 만들어 보기</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}

/** 좁은 화면 검색창. 상단바에는 돋보기만 있어서 이 화면 맨 위에 둔다 (데스크톱은 상단바 검색창을 쓴다) */
function SearchForm({ q, autoFocus }: { q: string; autoFocus?: boolean }) {
  return (
    <Form action="/search" role="search" className="relative lg:hidden">
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
      {/* 검색어가 바뀌면 입력칸을 새로 그린다 (같은 자리에서 다른 검색어로 옮겨 갈 때 이전 값이 남지 않게) */}
      <input
        key={q}
        name="q"
        type="search"
        defaultValue={q}
        autoFocus={autoFocus}
        maxLength={MAX_QUERY_LENGTH}
        enterKeyHint="search"
        autoComplete="off"
        aria-label="검색어"
        placeholder="캐릭터 이름, 소개, 태그, 제작자 닉네임"
        className="h-12 w-full rounded-full border border-border/70 bg-card pl-12 pr-4 text-base shadow-[0_2px_12px_rgb(0_0_0/0.04)] outline-none transition placeholder:text-[15px] placeholder:text-muted-foreground/80 focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
      />
    </Form>
  );
}

/** 최근 7일 인기 검색어. 홈 랭킹처럼 명조 순위 숫자를 세우고, 넓은 화면에서는 두 단(1~5, 6~10)으로 나눈다 */
function PopularSearches({ items }: { items: { query: string }[] }) {
  return (
    <SearchSection title="인기 검색어" description={`최근 ${POPULAR_SEARCH_DAYS}일`}>
      {items.length ? (
        <ol className="flex flex-col lg:grid lg:max-w-4xl lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-5 lg:gap-x-12">
          {items.map((p, i) => (
            <li key={p.query} className="min-w-0">
              <Link
                href={`/search?q=${encodeURIComponent(p.query)}`}
                prefetch={false}
                className="group flex min-w-0 items-center gap-4 rounded-xl py-2 transition lg:px-3 lg:hover:bg-card lg:hover:shadow-sm"
              >
                <RankNumber rank={i + 1} className={cn("w-7 shrink-0 text-center", i < 3 ? "text-2xl" : "text-xl")} />
                <span className="truncate text-[15px] font-medium transition group-hover:text-primary">{p.query}</span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground/80">아직 집계된 검색어가 없어요.</p>
      )}
    </SearchSection>
  );
}

/** 제작자 결과: 흰 줄 카드 (누르면 제작자 페이지) */
function CreatorResults({ creators }: { creators: CreatorSearchResult[] }) {
  return (
    <SearchSection title="제작자" count={creators.length}>
      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4">
        {creators.map((c) => (
          <li key={c.id} className="min-w-0">
            <Link
              href={`/creator/${c.id}`}
              className="group flex items-center gap-3.5 rounded-2xl border border-border/60 bg-card p-3 shadow-[0_2px_12px_rgb(0_0_0/0.04)] transition hover:shadow-md lg:p-4"
            >
              <AvatarImg src={c.image} name={c.name} className="size-11 border border-border/60 lg:size-12" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-semibold transition group-hover:text-primary">{c.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  캐릭터 {c.characterCount} · 팔로워 {compactNumber(c.followerCount)}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/60" />
            </Link>
          </li>
        ))}
      </ul>
    </SearchSection>
  );
}

function SearchSkeleton() {
  return (
    <div className="flex flex-col gap-6 lg:gap-9">
      <div className="h-12 w-full animate-pulse rounded-full bg-muted lg:hidden" />
      <div className="h-7 w-44 animate-pulse rounded bg-muted lg:h-9" />
      <CoverGridSkeleton />
    </div>
  );
}
