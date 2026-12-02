import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowUpRight, Hammer, PenLine } from "lucide-react";
import { DevNoteArticle, RoadmapBoard } from "@/components/dev-notes/dev-notes";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { devNoteStats, getDevNote, listDevNotes, listRoadmap } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS } from "@/lib/dev-notes/shared";
import { DISCORD_INVITE } from "@/lib/feedback/options";

export const metadata: Metadata = {
  title: "개발자 노트",
  description: "제작자와 독자 의견으로 아른이 어떻게 바뀌고 있는지 개발팀이 직접 기록해요.",
};

const PAGE_SIZE = 10;
const MAX_LIMIT = 100;

export default function DevNotesPage({ searchParams }: PageProps<"/dev-notes">) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="flex flex-col items-start overflow-hidden rounded-3xl border border-primary/20 bg-card bg-linear-to-br from-card via-card to-primary/15 p-5 sm:px-8 sm:py-7">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Hammer aria-hidden className="size-3.5" />
          개발팀이 직접 써요
        </span>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">개발자 노트</h1>
        <p className="mt-2 break-keep text-sm leading-relaxed text-foreground/75">
          제작자님과 독자님이 보내 주신 의견으로 아른이 어떻게 바뀌고 있는지 그때그때 적어요.
          <br className="hidden sm:block" /> 불편한 점이나 바라는 기능을 들려주시면 개발자가 직접 읽어요.
        </p>
        <Suspense fallback={<Skeleton className="mt-4 h-7 w-64 rounded-full" />}>
          <Stats />
        </Suspense>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild className="h-10 rounded-xl px-4 font-semibold">
            <Link href="/feedback/new">
              <PenLine aria-hidden />
              의견 보내기
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-10 rounded-xl px-4">
            <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer">
              디스코드에서 이야기하기
              <ArrowUpRight aria-hidden />
              <span className="sr-only">새 탭에서 열기</span>
            </a>
          </Button>
        </div>
      </header>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-56 w-full rounded-2xl" />
          </div>
        }
      >
        <DevNotesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Stats() {
  await connection();
  const { updates, requested } = await devNoteStats();
  if (!updates) return null;
  return (
    <p className="mt-4 flex flex-wrap gap-1.5 text-xs font-medium">
      <span className="rounded-full bg-background/70 px-2.5 py-1">
        최근 {DEV_NOTE_STATS_DAYS}일 업데이트 <strong className="text-primary">{updates}번</strong>
      </span>
      {requested > 0 && (
        <span className="rounded-full bg-background/70 px-2.5 py-1">
          그중 의견을 반영한 변경 <strong className="text-primary">{requested}건</strong>
        </span>
      )}
    </p>
  );
}

async function DevNotesContent({ searchParams }: { searchParams: PageProps<"/dev-notes">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const raw = Math.floor(Number(Array.isArray(sp.limit) ? sp.limit[0] : sp.limit));
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, PAGE_SIZE), MAX_LIMIT) : PAGE_SIZE;
  const noteId = typeof sp.note === "string" ? sp.note : null;
  const [{ items, hasMore }, roadmap, linked] = await Promise.all([listDevNotes(limit), listRoadmap(), noteId ? getDevNote(noteId) : null]);
  // 알림으로 연 노트가 지금 목록에 없으면(오래된 노트) 맨 위에 따로 보여 준다.
  const pinned = linked && !items.some((note) => note.id === linked.id) ? linked : null;
  return (
    <>
      {pinned && (
        <section aria-labelledby="linked-note-heading" className="flex flex-col gap-3">
          <h2 id="linked-note-heading" className="text-lg font-bold tracking-tight">
            알림에서 연 노트
          </h2>
          <DevNoteArticle note={pinned} />
        </section>
      )}
      <RoadmapBoard items={roadmap} />
      <section aria-labelledby="notes-heading" className="flex flex-col gap-3">
        <h2 id="notes-heading" className="text-lg font-bold tracking-tight">
          업데이트 기록
        </h2>
        {items.length ? (
          items.map((note) => <DevNoteArticle key={note.id} note={note} />)
        ) : (
          <p className="rounded-2xl border border-dashed border-foreground/15 px-5 py-10 text-center text-sm text-muted-foreground">
            첫 개발자 노트를 준비하고 있어요.
          </p>
        )}
        {hasMore && limit < MAX_LIMIT && (
          <Button asChild variant="outline" className="self-center rounded-xl">
            <Link href={`/dev-notes?limit=${Math.min(limit + PAGE_SIZE, MAX_LIMIT)}`} scroll={false}>
              이전 기록 더 보기
            </Link>
          </Button>
        )}
      </section>
    </>
  );
}
