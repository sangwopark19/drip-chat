import Link from "next/link";
import { ChevronRight, Hammer, Megaphone, MessagesSquare, Sparkles, TrendingUp, Wrench, type LucideIcon } from "lucide-react";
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

/*
 * 개발자 노트 화면(/dev-notes) 부품. 홈·알림 화면과 같은 결로 흰 카드·회색 아이콘을 쓰고, 강조색은 NEW·의견 반영 표시에만 쓴다.
 * 노트 목록은 휴대폰에서 월별 묶음마다 카드 하나(노트 사이 선), 넓은 화면(xl)에서는 왼쪽 날짜·점 + 노트마다 카드인 타임라인이다.
 */

/** 흰 카드 바탕 (홈 home-sections.tsx·알림 notification-center.tsx CARD와 같은 값) */
const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

const KIND_ICON: Record<DevNoteItem["kind"], LucideIcon> = { new: Sparkles, improve: TrendingUp, fix: Wrench };

const STATUS_STYLE: Record<RoadmapStatus, string> = {
  building: "bg-foreground/85 text-background",
  planned: "bg-muted text-foreground/75",
  reviewing: "border border-border text-muted-foreground",
};

/** 서버(UTC)와 브라우저에서 같은 날짜가 나오도록 서울 시간대로 고정한다. */
export function devNoteDate(date: Date, withYear = true) {
  return date.toLocaleDateString("ko-KR", { ...(withYear ? { year: "numeric" } : {}), month: "long", day: "numeric", timeZone: "Asia/Seoul" });
}

/** 의견에서 나온 변경 표시. 살펴보는 항목은 아직 반영 전이라 '받은 의견'으로 쓴다. */
function RequestedMark({ label = "의견 반영" }: { label?: string }) {
  return (
    <span className="ml-1.5 inline-flex items-center gap-0.5 whitespace-nowrap align-[1px] text-[11px] font-semibold text-primary">
      <MessagesSquare aria-hidden className="size-3" />
      {label}
    </span>
  );
}

function DevNoteArticle({ note, timeline }: { note: PublicDevNote; timeline: boolean }) {
  const requested = requestedCount(note.items);
  const fresh = isNew(note.publishedAt, DEV_NOTE_FRESH_DAYS);
  return (
    <article
      id={`note-${note.id}`}
      className={cn(
        "scroll-mt-[calc(var(--header-height)+1rem)] p-5 target:ring-2 target:ring-inset target:ring-primary/40 sm:p-6 xl:rounded-3xl",
        // 넓은 화면에서는 노트마다 카드다 (휴대폰은 묶음 카드 안의 한 칸).
        "xl:border xl:border-border/60 xl:bg-card xl:shadow-[0_2px_12px_rgb(0_0_0/0.04)]",
      )}
    >
      <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground", timeline && !fresh && !requested && "xl:hidden")}>
        {/* 넓은 화면의 타임라인은 왼쪽 칸에 날짜가 있다 */}
        <time dateTime={note.publishedAt.toISOString()} className={cn(timeline && "xl:hidden")}>
          {devNoteDate(note.publishedAt)}
        </time>
        {fresh && <span className="text-[11px] font-bold tracking-wide text-primary">NEW</span>}
        {requested > 0 && <span className="font-medium text-primary">의견 {requested}건 반영</span>}
      </p>
      <h3 className={cn("mt-1.5 break-keep text-[17px] font-bold leading-snug tracking-tight sm:text-lg", timeline && !fresh && !requested && "xl:mt-0")}>{note.title}</h3>
      {note.summary && <p className="mt-1.5 break-keep text-sm leading-relaxed text-muted-foreground">{note.summary}</p>}
      <ul className="mt-4 flex flex-col gap-2.5">
        {note.items.map((item, i) => {
          const Icon = KIND_ICON[item.kind];
          return (
            <li key={i} className="grid grid-cols-[3.75rem_minmax(0,1fr)] items-start gap-2">
              <span className="inline-flex items-center gap-1 pt-0.5 text-xs text-muted-foreground">
                <Icon aria-hidden className="size-3.5 shrink-0 text-foreground/50" />
                {DEV_NOTE_KIND_LABEL[item.kind]}
              </span>
              <p className="min-w-0 break-keep text-sm leading-relaxed [overflow-wrap:anywhere]">
                {item.text}
                {item.requested && <RequestedMark />}
              </p>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

/**
 * 노트 묶음. 휴대폰에서는 카드 하나에 노트를 선으로 나눠 담고, 넓은 화면에서는 왼쪽에 날짜·점을 둔 타임라인이 된다.
 * continues: 바로 아래 묶음이 같은 달로 이어지면 마지막 노트의 세로선도 아래로 잇는다.
 * timeline=false: 달 묶음 밖의 노트(알림에서 연 오래된 노트)는 연도까지 카드 안에 적고, 넓은 화면에서도 타임라인 카드 자리에 맞춰 둔다.
 */
export function DevNoteList({ notes, continues = false, timeline = true }: { notes: PublicDevNote[]; continues?: boolean; timeline?: boolean }) {
  return (
    <ul
      className={cn(
        "flex flex-col overflow-hidden rounded-3xl",
        CARD,
        "xl:gap-4 xl:overflow-visible xl:rounded-none xl:border-0 xl:bg-transparent xl:shadow-none",
        !timeline && "xl:pl-[5.75rem]",
      )}
    >
      {notes.map((note, i) => {
        const last = i === notes.length - 1;
        return (
          <li key={note.id} className={cn("border-b border-border/60 last:border-b-0 xl:border-b-0", timeline && "xl:grid xl:grid-cols-[4.5rem_minmax(0,1fr)] xl:gap-5")}>
            {/* 넓은 화면의 왼쪽 칸: 날짜와 타임라인 점·선 (휴대폰은 노트 안 첫 줄에 날짜가 있다) */}
            {timeline && (
              <div className="relative hidden pr-5 pt-[1.3rem] text-right text-xs text-muted-foreground xl:block">
                <time dateTime={note.publishedAt.toISOString()}>{devNoteDate(note.publishedAt, false)}</time>
                <span aria-hidden className="absolute right-0 top-6 size-2 rounded-full bg-foreground/25" />
                {(!last || continues) && <span aria-hidden className="absolute -bottom-10 right-[3.5px] top-8 w-px bg-border" />}
              </div>
            )}
            <DevNoteArticle note={note} timeline={timeline} />
          </li>
        );
      })}
    </ul>
  );
}

export type RoadmapView = { id: string; title: string; description: string; status: string; requested: boolean };

/**
 * 지금 살펴보는 항목. 휴대폰에서는 최신 노트 아래 흰 카드로, 넓은 화면에서는 오른쪽 고정 카드 안(inCard)에 놓인다.
 * 두 곳에 함께 그리고 화면 폭에 따라 하나만 보이므로 제목 id를 따로 받는다.
 */
export function RoadmapBoard({ items, headingId, inCard = false }: { items: RoadmapView[]; headingId: string; inCard?: boolean }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className={cn("flex flex-col gap-1", !inCard && "px-1")}>
        <h2 id={headingId} className={cn("font-serif font-semibold tracking-tight", inCard ? "text-base" : "text-lg")}>
          지금 살펴보고 있어요
        </h2>
        <p className="break-keep text-xs leading-relaxed text-muted-foreground">받은 의견 중 개발팀이 검토하거나 만들고 있는 것들이에요. 날짜를 약속하지는 않으며, 검토 결과에 따라 바뀔 수 있어요.</p>
      </div>
      <ul className={cn("flex flex-col divide-y divide-border/60", !inCard && cn("overflow-hidden rounded-3xl", CARD))}>
        {items.map((item) => {
          const status = (item.status in ROADMAP_STATUS_LABEL ? item.status : "reviewing") as RoadmapStatus;
          return (
            <li key={item.id} className={cn("flex items-start gap-3", inCard ? "py-3 last:pb-0" : "px-4 py-3.5 sm:px-5")}>
              <span className={cn("mt-px shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4", STATUS_STYLE[status])}>{ROADMAP_STATUS_LABEL[status]}</span>
              <div className="min-w-0 flex-1">
                <p className="break-keep text-sm font-semibold leading-snug [overflow-wrap:anywhere]">
                  {item.title}
                  {item.requested && <RequestedMark label="받은 의견" />}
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

/** 홈 맨 위 한 줄: 가장 최근 개발자 노트로 바로 간다. 좁은 화면에서는 화면 폭을 다 쓰는 얇은 띠, 넓은 화면에서는 둥근 줄이다. */
export function DevNoteStrip({ note }: { note: PublicDevNote }) {
  return (
    <Link
      href={devNoteHref(note.id)}
      className="group -mx-4 flex items-center gap-2 bg-muted px-4 py-2.5 text-xs transition-colors hover:bg-accent sm:mx-0 sm:gap-3 sm:rounded-xl sm:px-5 sm:py-3 sm:text-sm"
    >
      <Megaphone aria-hidden className="size-4 shrink-0 text-primary sm:size-[18px]" />
      <p className="min-w-0 flex-1 truncate font-medium text-foreground/80">
        <span className="font-bold text-foreground">개발자 노트</span>
        <span aria-hidden> · </span>
        <time dateTime={note.publishedAt.toISOString()}>{devNoteDate(note.publishedAt, false)}</time>
        <span aria-hidden> · </span>
        {note.title}
      </p>
      {isNew(note.publishedAt, DEV_NOTE_FRESH_DAYS) && (
        <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground">NEW</span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
