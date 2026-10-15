import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { after } from "next/server";
import { Search, Sparkles, TrendingUp } from "lucide-react";
import { FilterChips } from "@/components/discover/filter-chips";
import { RecentSearches, RememberSearch } from "@/components/discover/recent-searches";
import { CharacterGrid, EmptyState, GridSkeleton } from "@/components/discover/section";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { compactNumber } from "@/lib/format";
import { listCharacters, popularTags, searchCreators, type CharacterSort, type CreatorSearchResult } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { logSearch, normalizeQuery, popularSearches } from "./search-log";

export const metadata: Metadata = { title: "검색" };

const MAX_QUERY_LENGTH = 50;

const SORTS: Record<string, CharacterSort> = { relevance: "relevance", chats: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "relevance", label: "정확도순" },
  { value: "chats", label: "대화량순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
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
      <div className="flex flex-col gap-8 pb-10">
        <SearchForm q="" autoFocus />
        <RecentSearches />
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
            <TrendingUp className="size-4" />
            인기 검색어
          </h2>
          {popular.length ? (
            <ol className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              {popular.map((p, i) => (
                <li key={p.query}>
                  <Link
                    href={`/search?q=${encodeURIComponent(p.query)}`}
                    prefetch={false}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted"
                  >
                    <span className={i < 3 ? "w-5 font-bold text-primary" : "w-5 font-semibold text-muted-foreground"}>{i + 1}</span>
                    <span className="truncate">{p.query}</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground/80">아직 집계된 검색어가 없어요.</p>
          )}
        </section>
        {tags.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-muted-foreground">인기 태그</h2>
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <Link key={t.name} href={`/tags/${encodeURIComponent(t.name)}`} className="rounded-full bg-muted px-3 py-1.5 text-sm">
                  #{t.name}
                </Link>
              ))}
            </div>
          </section>
        )}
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
    <div className="flex flex-col gap-6 pb-10">
      <RememberSearch query={q} />
      <SearchForm q={q} />
      {creators.length > 0 && <CreatorResults creators={creators} />}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            &lsquo;<span className="text-foreground">{q}</span>&rsquo; 캐릭터 {items.length}
            {items.length >= 60 ? "+" : ""}개
          </p>
          {items.length > 1 && <FilterChips basePath="/search" params={params} name="sort" options={SORT_OPTIONS} />}
        </div>
        <CharacterGrid
          items={items}
          empty={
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
          }
        />
      </section>
    </div>
  );
}

function SearchForm({ q, autoFocus }: { q: string; autoFocus?: boolean }) {
  return (
    <form action="/search" className="relative" role="search">
      <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
      <input
        name="q"
        type="search"
        defaultValue={q}
        autoFocus={autoFocus}
        maxLength={MAX_QUERY_LENGTH}
        enterKeyHint="search"
        aria-label="검색어"
        placeholder="캐릭터 이름, 소개, 태그, 크리에이터 닉네임"
        className="h-12 w-full rounded-2xl border border-border bg-card pl-12 pr-4 text-[15px] outline-none focus:border-primary/60"
      />
    </form>
  );
}

function CreatorResults({ creators }: { creators: CreatorSearchResult[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-muted-foreground">크리에이터 {creators.length}</h2>
      <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
        {creators.map((c) => (
          <Link
            key={c.id}
            href={`/creator/${c.id}`}
            className="flex w-56 shrink-0 items-center gap-3 rounded-2xl border border-border/70 bg-card p-3 hover:border-primary/40"
          >
            <Avatar className="size-11">
              {c.image && <AvatarImage src={c.image} alt="" />}
              <AvatarFallback>{c.name.slice(0, 1)}</AvatarFallback>
            </Avatar>
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-semibold">{c.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                캐릭터 {c.characterCount} · 팔로워 {compactNumber(c.followerCount)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function SearchSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="h-12 w-full animate-pulse rounded-2xl bg-muted" />
      <GridSkeleton />
    </div>
  );
}
