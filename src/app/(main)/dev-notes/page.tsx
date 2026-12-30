import { cache, Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowUpRight, PenLine } from "lucide-react";
import { DevNoteList, RoadmapBoard } from "@/components/dev-notes/dev-notes";
import { EmptyState } from "@/components/discover/section";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { devNoteStats, getDevNote, listDevNotes, listRoadmap } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS, devNoteMonth, splitByMonth } from "@/lib/dev-notes/shared";
import { DISCORD_INVITE } from "@/lib/feedback/options";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "개발자 노트",
  description: "제작자와 독자 의견으로 아른이 어떻게 바뀌고 있는지 개발팀이 직접 기록해요.",
};

/*
 * 개발자 노트. 휴대폰은 제목 → 최신 노트 → 지금 살펴보는 것 → 월별 묶음 → 의견 보내기 순서다.
 * 넓은 화면(xl)은 2단: 왼쪽은 월별 타임라인, 오른쪽은 살펴보는 것과 의견 보내기를 담은 고정 칸.
 * 살펴보는 것은 두 자리에 함께 그리고 화면 폭에 따라 하나만 보인다 (조회는 cache로 한 번).
 */

const PAGE_SIZE = 10;
const MAX_LIMIT = 100;

const roadmapOnce = cache(listRoadmap);

export default function DevNotesPage({ searchParams }: PageProps<"/dev-notes">) {
  return (
    <PageFrame className="gap-4">
      <PageHeader title="개발자 노트" />
      <div className="flex max-w-read flex-col gap-8 xl:grid xl:max-w-none xl:grid-cols-[minmax(0,42.5rem)_minmax(0,20rem)] xl:items-start xl:gap-x-10">
        <Suspense
          fallback={
            <div className="flex flex-col gap-4">
              <Skeleton className="h-56 w-full rounded-card" />
              <Skeleton className="h-40 w-full rounded-card" />
            </div>
          }
        >
          <DevNotesContent searchParams={searchParams} />
        </Suspense>
        <aside aria-label="의견 보내기" className="flex flex-col gap-5 xl:sticky xl:top-[calc(var(--header-height)+1.5rem)] xl:max-h-[calc(100dvh-var(--header-height)-3rem)] xl:overflow-y-auto">
          {/* 넓은 화면: 살펴보는 것은 이 칸에 둔다 (항목이 없으면 칸째 숨는다) */}
          <div className="hidden xl:block xl:empty:hidden">
            <Suspense fallback={<Skeleton className="h-48 w-full rounded-card" />}>
              <AsideRoadmap />
            </Suspense>
          </div>
          <div className="flex flex-col items-start gap-1 border-t border-border/60 pt-4">
            <Suspense fallback={<Skeleton className="h-4 w-56" />}>
              <Stats />
            </Suspense>
            <p className="text-sub break-keep text-muted-foreground">불편한 점이나 바라는 기능을 들려주시면 개발자가 직접 읽어요.</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
              <Button asChild size="lg" variant="outline">
                <Link href="/feedback/new"><PenLine aria-hidden />의견 보내기</Link>
              </Button>
              <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-0.5 text-sub font-semibold text-muted-foreground transition-colors hover:text-foreground">
                디스코드에서 이야기하기
                <ArrowUpRight aria-hidden className="size-4" />
                <span className="sr-only">새 탭에서 열기</span>
              </a>
            </div>
          </div>
        </aside>
      </div>
    </PageFrame>
  );
}

async function Stats() {
  await connection();
  const { updates, requested } = await devNoteStats();
  if (!updates) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-label text-muted-foreground">
      <span>
        최근 {DEV_NOTE_STATS_DAYS}일 업데이트 <strong className="font-semibold tabular-nums text-foreground">{updates}번</strong>
      </span>
      {requested > 0 && (
        <>
          <span aria-hidden>·</span>
          <span>
            그중 의견을 반영한 변경 <strong className="font-semibold tabular-nums text-foreground">{requested}건</strong>
          </span>
        </>
      )}
    </p>
  );
}

async function AsideRoadmap() {
  await connection();
  const items = await roadmapOnce();
  if (!items.length) return null;
  return <RoadmapBoard items={items} headingId="roadmap-heading-aside" />;
}

async function DevNotesContent({ searchParams }: { searchParams: PageProps<"/dev-notes">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const raw = Math.floor(Number(Array.isArray(sp.limit) ? sp.limit[0] : sp.limit));
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, PAGE_SIZE), MAX_LIMIT) : PAGE_SIZE;
  const noteId = typeof sp.note === "string" ? sp.note : null;
  const [{ items, hasMore }, roadmap, linked] = await Promise.all([listDevNotes(limit), roadmapOnce(), noteId ? getDevNote(noteId) : null]);
  // 알림으로 연 노트가 지금 목록에 없으면(오래된 노트) 맨 위에 따로 보여 준다.
  const pinned = linked && !items.some((note) => note.id === linked.id) ? linked : null;
  const [newest, ...rest] = items;
  const newestMonth = newest ? devNoteMonth(newest.publishedAt) : null;
  const months = splitByMonth(rest);
  return (
    <div className="flex min-w-0 flex-col gap-8 xl:gap-4">
      {pinned && (
        <section aria-labelledby="linked-note-heading" className="flex flex-col gap-3 xl:pb-4">
          <h2 id="linked-note-heading" className="text-title">
            알림에서 연 노트
          </h2>
          <DevNoteList notes={[pinned]} timeline={false} />
        </section>
      )}
      <section aria-labelledby="notes-heading" className="flex flex-col gap-3">
        {/* 제목 바로 아래가 최신 노트다. 묶음 이름은 화면 낭독기에만 읽힌다 */}
        <h2 id="notes-heading" className="sr-only">
          업데이트 기록
        </h2>
        {newest && newestMonth ? (
          <>
            {/* 넓은 화면은 최신 노트도 월별 타임라인의 첫 칸이라 달 이름을 위에 둔다 */}
            <p aria-hidden className="hidden text-body font-semibold text-foreground/80 xl:block">{newestMonth.label}</p>
            <DevNoteList notes={[newest]} continues={months[0]?.key === newestMonth.key} />
          </>
        ) : (
          <EmptyState title="첫 개발자 노트를 준비하고 있어요." />
        )}
      </section>
      <div className="xl:hidden">
        <RoadmapBoard items={roadmap} headingId="roadmap-heading" />
      </div>
      {months.map((group, i) => (
        <section key={group.key} aria-labelledby={`notes-month-${group.key}`} className={cn("flex flex-col gap-3", (i > 0 || group.key !== newestMonth?.key) && "xl:pt-4")}>
          <h2
            id={`notes-month-${group.key}`}
            className={cn(
              "text-body font-semibold text-foreground/80",
              // 넓은 화면에서 최신 노트와 같은 달이면 위에 이미 달 이름이 있으므로 화면에서만 숨긴다.
              i === 0 && group.key === newestMonth?.key && "xl:sr-only",
            )}
          >
            {group.label}
          </h2>
          <DevNoteList notes={group.items} continues={false} />
        </section>
      ))}
      {hasMore && limit < MAX_LIMIT && (
        <Button asChild variant="outline" size="lg" className="self-center xl:ml-[5.75rem] xl:self-start">
          <Link href={`/dev-notes?limit=${Math.min(limit + PAGE_SIZE, MAX_LIMIT)}`} scroll={false}>
            이전 기록 더 보기
          </Link>
        </Button>
      )}
    </div>
  );
}
