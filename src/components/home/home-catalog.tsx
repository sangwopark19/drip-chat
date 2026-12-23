"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronDown, ChevronRight, MessageCircle } from "lucide-react";
import { PosterImage } from "@/components/character/poster-image";
import { CardLikeToggle } from "@/components/discover/card-like-toggle";
import { TabScroller } from "@/components/layout/tab-scroller";
import { compactNumber } from "@/lib/format";
import type { HomeFeed, HomePoster } from "./first-shelves";
import { HOME_PAGE_SIZE } from "@/lib/discover";

function Work({ work, rank, label, liked, priority, related }: {
  work: HomePoster;
  rank?: number;
  label?: string;
  liked?: boolean;
  priority: boolean;
  related?: HomePoster[];
}) {
  return (
    <article className="relative min-w-0">
      <Link href={`/character/${work.id}`} prefetch={false} data-poster="" aria-label={`${work.name} · ${work.creatorName}`}
        className="group block rounded-xl">
        <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-muted">
          <PosterImage src={work.imageUrl} priority={priority} />
          {work.isAdult && <span aria-label="19세 이상" className="absolute left-2 top-2 rounded bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white">19</span>}
          {work.count !== null && (
            <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/65 px-2 py-1 text-xs font-semibold text-white">
              <MessageCircle aria-hidden className="size-3.5" /><span className="sr-only">대화</span>{compactNumber(work.count)}
            </span>
          )}
        </span>
        <h2 className="mt-2.5 line-clamp-2 text-base font-bold leading-snug tracking-tight [overflow-wrap:anywhere] group-hover:text-primary lg:text-lg">
          {rank && <span className="mr-1.5 text-primary">{rank}<span className="sr-only">위</span></span>}
          {work.name}
        </h2>
        {work.blurb && <p className="mt-0.5 line-clamp-2 min-h-[3em] text-[13px] leading-[1.5] font-medium break-words text-foreground/75 lg:text-sm">{work.blurb}</p>}
      </Link>
      {work.tags.length > 0 && (
        <div className="mt-1 flex h-8 items-center gap-1" aria-label="작품 태그">
          {work.tags.map(tag => (
            <Link key={tag} prefetch={false} rel="nofollow" href={`/tags/${encodeURIComponent(tag)}`}
              className="group inline-flex h-8 min-w-0 items-center focus-visible:-outline-offset-2 max-sm:[&:nth-child(n+3)]:hidden">
              <span className="truncate rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground/80 group-hover:text-primary">#{tag}</span>
            </Link>
          ))}
        </div>
      )}
      <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium leading-5 text-muted-foreground lg:text-[13px]">
        <span className="max-w-[56%] truncate">{work.creatorName}</span>
        {label && <><span aria-hidden>·</span><span className="truncate text-primary">{label}</span></>}
      </p>
      {related?.map(other => (
        <Link key={other.id} href={`/character/${other.id}`} prefetch={false}
          className="mt-2 flex min-h-11 items-center justify-between gap-1 border-t py-2 text-sm font-semibold hover:text-primary">
          <span className="line-clamp-2 break-all">
            {other.isAdult && <span className="mr-1 rounded bg-red-700 px-1 text-xs text-white">19</span>}
            {other.name}
          </span>
          <ChevronRight aria-hidden className="size-4 shrink-0" />
        </Link>
      ))}
      {liked && <CardLikeToggle characterId={work.id} name={work.name} initialLiked className="absolute top-1 right-1" />}
    </article>
  );
}

/**
 * 서버가 승인한 목록의 키만 고른다. 상세에서 돌아올 때도 보던 탭과 더보기 범위를 유지한다.
 * covers는 필터 ID별 성인 작품 표지 줄이고 전체는 빈 문자열이다.
 */
export function HomeCatalog({ feed, controls, covers }: { feed: HomeFeed; controls: React.ReactNode; covers: Record<string, React.ReactNode> }) {
  const query = useSearchParams();
  const { filters, works, source } = feed;
  const selected = filters.find(f => f.id === query.get("shelf")) ?? (feed.ids.length ? undefined : filters[0]);
  const allCovers = query.get("covers") === "all";
  const grouped = allCovers ? undefined : selected?.grouped;
  const collection = grouped ?? selected ?? feed;
  const { ids } = collection;
  const firstPage = collection.firstCount;
  const page = Number(query.get("more"));
  const pages = Number.isSafeInteger(page) && page > 0 ? Math.min(page, ids.length) : 0;
  const limit = firstPage + pages * HOME_PAGE_SIZE;

  function choose(id?: string, more = 0, showAll = false) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("shelf", id);
    else url.searchParams.delete("shelf");
    if (more) url.searchParams.set("more", String(more));
    else url.searchParams.delete("more");
    if (showAll) url.searchParams.set("covers", "all");
    else url.searchParams.delete("covers");
    window.history.replaceState(null, "", url);
  }
  const choices = feed.ids.length ? [{ id: "", title: "전체" }, ...filters] : filters;
  const active = selected?.id ?? "";
  const trio = (grouped || selected?.kind === "contest" || selected?.kind === "boost") && Math.min(limit, ids.length) === 3;
  return (
    <>
      <div className="my-2 flex min-w-0 items-center gap-2 lg:my-3">
        <TabScroller active={active} className="min-w-0 flex-1">
          <nav aria-label="홈 작품 필터" className="flex w-max gap-2">
            {choices.map(({ id, title }) => (
              <button key={id} type="button" aria-current={active === id ? "page" : undefined} aria-pressed={active === id}
                onClick={() => choose(id)} className="group flex h-11 shrink-0 items-center rounded-full">
                <span className="flex h-[38px] items-center rounded-full border border-border px-3 text-sm font-semibold text-muted-foreground group-hover:border-foreground/50 group-aria-pressed:border-foreground group-aria-pressed:bg-foreground group-aria-pressed:text-background">
                  {title}
                </span>
              </button>
            ))}
          </nav>
        </TabScroller>
        <div className="hidden lg:flex">{controls}</div>
      </div>
      {selected?.description && <p className="mb-3 text-sm text-muted-foreground">{selected.description}</p>}
      {selected?.grouped && (
        <div className="mb-2 flex items-center justify-between gap-3 text-[13px] text-muted-foreground lg:text-sm">
          <span>{grouped ? "제작자별 최신작을 먼저 보여드려요" : "모든 작품의 표지를 보여드려요"}</span>
          <button type="button" onClick={() => choose(selected.id, 0, !!grouped)} className="min-h-11 shrink-0 font-semibold text-primary">
            {grouped ? "전체 표지 보기" : "제작자별 보기"}
          </button>
        </div>
      )}
      <p className="sr-only" aria-live="polite">{selected?.title ?? "전체"} {ids.length ? `작품 ${Math.min(limit, ids.length)}편 표시` : "성인 작품 표지 표시"}</p>
      <section aria-label={selected?.title ?? "전체 작품"} className={`grid grid-cols-2 gap-x-2.5 gap-y-6 sm:grid-cols-3 sm:gap-x-4 lg:gap-y-7 ${trio ? "" : "lg:grid-cols-4"}`}>
        {covers[active]}
        {ids.slice(0, limit).map((id, i) => (
          <Work key={id} work={works.get(id)!} rank={selected?.ranked ? i + 1 : undefined} liked={selected?.liked}
            related={grouped?.related.get(id)?.map(other => works.get(other)!)}
            label={selected ? undefined : source.get(id)} priority={i < 2} />
        ))}
      </section>
      <div className="mt-6 flex justify-center">
        {limit < ids.length ? (
          <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-5 text-sm font-semibold hover:bg-muted"
            onClick={() => choose(selected?.id, pages + 1, allCovers)}>
            {limit ? "작품 더보기" : "작품 보기"} <ChevronDown aria-hidden className="size-4" />
          </button>
        ) : selected?.href && ids.length ? (
          <Link className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold hover:text-primary" href={selected.href}>
            {selected.title} 전체보기 <ChevronRight aria-hidden className="size-4" />
          </Link>
        ) : null}
      </div>
    </>
  );
}
