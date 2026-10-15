import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Search } from "lucide-react";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { listCharacters, popularTags } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "검색" };

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <Suspense fallback={<GridSkeleton />}>
        <SearchResults searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function SearchResults({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 50);
  const [items, tags] = await Promise.all([
    q ? listCharacters({ viewer: await getCurrentUser(), query: q, sort: "popular", limit: 60 }) : Promise.resolve([]),
    q ? Promise.resolve([]) : popularTags(24),
  ]);
  return (
    <div className="flex flex-col gap-6 pb-10">
      <form action="/search" className="relative">
        <Search className="absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
        <input
          name="q"
          defaultValue={q}
          autoFocus
          placeholder="캐릭터 이름, 소개, 태그로 검색"
          className="h-12 w-full rounded-2xl border border-border bg-card pl-12 pr-4 text-[15px] outline-none focus:border-primary/60"
        />
      </form>
      {q ? (
        <>
          <p className="text-sm text-muted-foreground">
            &lsquo;{q}&rsquo; 검색 결과 {items.length}개
          </p>
          <CharacterGrid items={items} />
        </>
      ) : (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-muted-foreground">인기 태그</h2>
          <div className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <Link key={t.name} href={`/tags/${encodeURIComponent(t.name)}`} className="rounded-full bg-muted px-3 py-1.5 text-sm">
                #{t.name}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
