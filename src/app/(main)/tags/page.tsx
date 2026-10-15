import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { X } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { Skeleton } from "@/components/ui/skeleton";
import { listCharacters, popularTags, primaryTags, type CharacterSort } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "태그" };

/** 한 번에 고를 수 있는 태그 수 */
const MAX_SELECTED = 5;

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "popular", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function TagsPage(props: PageProps<"/tags">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense
        fallback={
          <div className="flex flex-col gap-5">
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <GridSkeleton count={5} />
          </div>
        }
      >
        <TagExplorer searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

function parseSelected(raw: unknown) {
  const value = typeof raw === "string" ? raw : "";
  const list = value
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 30);
  return [...new Set(list)].slice(0, MAX_SELECTED);
}

function tagsHref(selected: string[], sort?: string) {
  const qs = new URLSearchParams();
  if (selected.length) qs.set("selected", selected.join(","));
  if (sort && sort !== "popular" && selected.length) qs.set("sort", sort);
  const s = qs.toString();
  return s ? `/tags?${s}` : "/tags";
}

async function TagExplorer({ searchParams }: { searchParams: PageProps<"/tags">["searchParams"] }) {
  const sp = await searchParams;
  const selected = parseSelected(sp.selected);
  const sortKey = typeof sp.sort === "string" && sp.sort in SORTS ? sp.sort : "popular";
  const viewer = await getCurrentUser();

  const [primary, popular, items] = await Promise.all([
    primaryTags(viewer),
    popularTags(80, viewer),
    selected.length ? listCharacters({ viewer, tagsAll: selected, sort: SORTS[sortKey], limit: 60 }) : Promise.resolve(null),
  ]);

  const toggle = (name: string) => {
    const next = selected.includes(name) ? selected.filter((t) => t !== name) : [...selected, name].slice(-MAX_SELECTED);
    return tagsHref(next, sortKey);
  };
  const counts = new Map(popular.map((t) => [t.name, t.count]));
  const others = popular.filter((t) => !primary.some((p) => p.name === t.name));

  return (
    <div className="flex flex-col gap-6 pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">태그로 찾기</h1>
        <p className="text-sm text-muted-foreground">태그를 여러 개 고르면 모두 가진 캐릭터만 보여 드려요. (최대 {MAX_SELECTED}개)</p>
      </div>

      {primary.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-sm font-semibold text-muted-foreground">대표 태그</h2>
          <div className="flex flex-wrap gap-2">
            {primary.map((t) => (
              <TagChip key={t.name} name={t.name} href={toggle(t.name)} active={selected.includes(t.name)} count={counts.get(t.name)} primary />
            ))}
          </div>
        </section>
      )}

      {items && (
        <section className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">선택한 태그</span>
            {selected.map((t) => (
              <Link
                key={t}
                href={toggle(t)}
                className="flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1 text-sm font-medium text-primary"
                aria-label={`${t} 선택 해제`}
              >
                #{t}
                <X className="size-3.5" />
              </Link>
            ))}
            <Link href="/tags" className="ml-auto text-xs text-muted-foreground hover:text-foreground">
              모두 해제
            </Link>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">캐릭터 {items.length}{items.length >= 60 ? "+" : ""}개</p>
            <FilterChips
              basePath="/tags"
              params={{ selected: selected.join(","), ...(sortKey !== "popular" ? { sort: sortKey } : {}) }}
              name="sort"
              options={SORT_OPTIONS}
            />
          </div>
          <CharacterGrid
            items={items}
            empty={
              <p className="py-14 text-center text-sm text-muted-foreground">
                고른 태그를 모두 가진 캐릭터가 없어요. 태그를 하나씩 빼 보세요.
              </p>
            }
          />
        </section>
      )}

      <section className="flex flex-col gap-2.5">
        <h2 className="text-sm font-semibold text-muted-foreground">인기 태그</h2>
        {others.length ? (
          <div className="flex flex-wrap gap-2">
            {others.map((t) => (
              <TagChip key={t.name} name={t.name} href={toggle(t.name)} active={selected.includes(t.name)} count={t.count} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground/80">아직 태그가 없어요.</p>
        )}
      </section>
    </div>
  );
}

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
      scroll={false}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3.5 py-1.5 text-sm transition",
        primary ? "border-border bg-muted/60 font-medium" : "border-border bg-card",
        active ? "border-primary bg-primary/15 text-primary" : "hover:border-primary/50",
      )}
    >
      #{name}
      {count !== undefined && <span className="ml-1 text-xs text-muted-foreground">{count}</span>}
    </Link>
  );
}
