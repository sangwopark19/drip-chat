import Link from "next/link";
import { ChevronRight, Hammer, MessagesSquare, Sparkles, TrendingUp, Wrench, type LucideIcon } from "lucide-react";
import type { DevNoteItem } from "@/db/schema";
import type { PublicDevNote } from "@/lib/dev-notes/data";
import {
  DEV_NOTE_FRESH_DAYS,
  DEV_NOTE_KIND_LABEL,
  devNoteHref,
  requestedCount,
  ROADMAP_STATUS_LABEL,
  type RoadmapStatus,
} from "@/lib/dev-notes/shared";
import { isNew } from "@/lib/format";
import { cn } from "@/lib/utils";

const KIND_STYLE: Record<DevNoteItem["kind"], { icon: LucideIcon; className: string }> = {
  new: { icon: Sparkles, className: "bg-primary/12 text-primary" },
  improve: { icon: TrendingUp, className: "bg-sky-500/12 text-sky-600 dark:text-sky-300" },
  fix: { icon: Wrench, className: "bg-amber-500/12 text-amber-700 dark:text-amber-300" },
};

const STATUS_STYLE: Record<RoadmapStatus, string> = {
  building: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  planned: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  reviewing: "bg-muted text-muted-foreground",
};

/** 서버(UTC)와 브라우저에서 같은 날짜가 나오도록 서울 시간대로 고정한다. */
export function devNoteDate(date: Date, withYear = true) {
  return date.toLocaleDateString("ko-KR", { ...(withYear ? { year: "numeric" } : {}), month: "long", day: "numeric", timeZone: "Asia/Seoul" });
}

/** 의견에서 나온 변경 표시. 살펴보는 항목은 아직 반영 전이라 '받은 의견'으로 쓴다. */
export function RequestedChip({ label = "의견 반영", className }: { label?: string; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold leading-5 text-primary", className)}>
      <MessagesSquare aria-hidden className="size-3" />
      {label}
    </span>
  );
}

export function DevNoteArticle({ note }: { note: PublicDevNote }) {
  const requested = requestedCount(note.items);
  return (
    <article id={`note-${note.id}`} className="scroll-mt-[calc(var(--header-height)+1rem)] rounded-2xl border bg-card p-5 target:ring-2 target:ring-primary/50 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <time dateTime={note.publishedAt.toISOString()}>{devNoteDate(note.publishedAt)}</time>
        {isNew(note.publishedAt, DEV_NOTE_FRESH_DAYS) && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">NEW</span>}
        {requested > 0 && (
          <>
            <span aria-hidden>·</span>
            <span className="font-medium text-primary">의견 {requested}건 반영</span>
          </>
        )}
      </div>
      <h2 className="mt-1.5 break-keep text-lg font-bold tracking-tight sm:text-xl">{note.title}</h2>
      {note.summary && <p className="mt-1.5 break-keep text-sm leading-relaxed text-foreground/75">{note.summary}</p>}
      <ul className="mt-4 flex flex-col gap-2.5">
        {note.items.map((item, i) => {
          const { icon: Icon, className } = KIND_STYLE[item.kind];
          return (
            <li key={i} className="flex items-start gap-2.5">
              <span className={cn("mt-px inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4", className)}>
                <Icon aria-hidden className="size-3" />
                {DEV_NOTE_KIND_LABEL[item.kind]}
              </span>
              <p className="min-w-0 flex-1 break-keep text-sm leading-relaxed [overflow-wrap:anywhere]">
                {item.text}
                {item.requested && <RequestedChip className="ml-1.5 align-[1px]" />}
              </p>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

export type RoadmapView = { id: string; title: string; description: string; status: string; requested: boolean };

export function RoadmapBoard({ items }: { items: RoadmapView[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="roadmap-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="roadmap-heading" className="text-lg font-bold tracking-tight">지금 살펴보고 있어요</h2>
        <p className="break-keep text-xs leading-relaxed text-muted-foreground">받은 의견 중 개발팀이 검토하거나 만들고 있는 것들이에요. 날짜를 약속하지는 않으며, 검토 결과에 따라 바뀔 수 있어요.</p>
      </div>
      <ul className="divide-y divide-border/70 overflow-hidden rounded-2xl border bg-card">
        {items.map((item) => {
          const status = (item.status in ROADMAP_STATUS_LABEL ? item.status : "reviewing") as RoadmapStatus;
          return (
            <li key={item.id} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
              <span className={cn("mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4", STATUS_STYLE[status])}>{ROADMAP_STATUS_LABEL[status]}</span>
              <div className="min-w-0 flex-1">
                <p className="break-keep text-sm font-semibold [overflow-wrap:anywhere]">
                  {item.title}
                  {item.requested && <RequestedChip label="받은 의견" className="ml-1.5 align-[1px]" />}
                </p>
                {item.description && <p className="mt-0.5 break-keep text-xs leading-relaxed text-muted-foreground">{item.description}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 피드백함에서 개발자 노트로: 보낸 의견이 어디에 반영되는지 알려 준다. */
export function DevNotesLinkCard() {
  return (
    <Link
      href="/dev-notes"
      className="group flex min-h-20 items-center gap-3 rounded-2xl border border-primary/20 bg-primary/[0.06] px-4 py-3 transition-colors hover:border-primary/40 hover:bg-primary/10 sm:gap-4 sm:px-5"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
        <Hammer aria-hidden className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold sm:text-base">개발자 노트</p>
        <p className="mt-0.5 break-keep text-xs leading-relaxed text-muted-foreground sm:text-sm">반영한 의견과 지금 살펴보는 의견을 공개해요. 반영되면 알림으로도 알려 드려요.</p>
      </div>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

/** 홈 상단 한 줄: 가장 최근 개발자 노트로 바로 간다. */
export function DevNoteStrip({ note, className }: { note: PublicDevNote; className?: string }) {
  const requested = requestedCount(note.items);
  const fresh = isNew(note.publishedAt, DEV_NOTE_FRESH_DAYS);
  return (
    <Link
      href={devNoteHref(note.id)}
      className={cn(
        "group flex min-h-14 items-center gap-3 rounded-2xl border border-primary/20 bg-primary/[0.06] px-3.5 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary/10 sm:px-4",
        className,
      )}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
        <Hammer aria-hidden className="size-[18px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
          개발자 노트
          <span aria-hidden className="font-normal text-muted-foreground">·</span>
          <time dateTime={note.publishedAt.toISOString()} className="font-normal text-muted-foreground">{devNoteDate(note.publishedAt, false)}</time>
          {fresh && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">NEW</span>}
        </span>
        <span className="truncate text-sm font-semibold">
          {note.title}
          {requested > 0 && <span className="ml-1.5 hidden text-xs font-medium text-muted-foreground sm:inline">의견 {requested}건 반영</span>}
        </span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
