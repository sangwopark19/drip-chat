import { useId, type ReactNode } from "react";
import { ProgressLink as Link } from "@/components/layout/intent-link";
import { ChevronRight, Star } from "lucide-react";
import { CharacterCard as CoverCard, PairingBadge } from "@/components/character/character-card";
import { AvatarImg } from "@/components/common/avatar-img";
import { HScroll } from "@/components/common/h-scroll";
import { resumeLabel } from "@/lib/resume-hint";
import { relativeTime } from "@/lib/format";
import { pairingBadges } from "@/lib/pairing";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { ResumeItem, ResumeLead } from "@/lib/queries/home";
import { cn } from "@/lib/utils";

export { CharacterCard as CoverCard, CoverCardContent } from "@/components/character/character-card";
export const CARD = "border border-border/70 bg-card";

export function SectionHead({
  title,
  description,
  href,
  linkLabel = "전체보기",
  mark,
}: {
  title: string;
  description?: string;
  href?: string;
  /** href 링크 글자 (마이페이지 페르소나는 '관리') */
  linkLabel?: string;
  /** 제목 옆 작은 표시 (순위 섹션의 불꽃) */
  mark?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="flex min-w-0 items-center gap-1.5 font-serif text-[21px] leading-tight font-bold tracking-tight lg:text-2xl">
          <span className="line-clamp-2 break-words">{title}</span>
          {mark}
        </h2>
        {description && <p className="text-[13px] text-muted-foreground lg:text-sm">{description}</p>}
      </div>
      {href && (
        <Link href={href} className="-my-1 flex min-h-10 shrink-0 items-center text-sm text-muted-foreground hover:text-foreground lg:text-sm">
          {linkLabel} <ChevronRight className="size-4" />
        </Link>
      )}
    </div>
  );
}

/** 이름 옆 작은 표시 (공식·온리·19) */
export function Marks({ c }: { c: Pick<CharacterCardData, "isOfficial" | "isExclusive" | "isAdult"> }) {
  const mark = "flex h-4 shrink-0 items-center rounded px-1 text-[10px] font-bold leading-none";
  return (
    <>
      {c.isOfficial && <span className={cn(mark, "bg-foreground text-background")}>공식</span>}
      {c.isExclusive && <span className={cn(mark, "bg-violet-600 text-white")}>온리</span>}
      {c.isAdult && <span className={cn(mark, "bg-red-600 text-white")}>19</span>}
    </>
  );
}

export function Pairings({ pairing }: { pairing: string }) {
  return pairingBadges(pairing).map((b) => <PairingBadge key={b} label={b} />);
}

/** 명조 순위 숫자. 1위는 강조색, 2·3위는 기울이고 아래 순위로 갈수록 옅어진다. 크기는 className으로 정한다 */
export function RankNumber({ rank, className }: { rank: number; className?: string }) {
  return (
    <span
      className={cn(
        "font-serif font-bold leading-none",
        rank <= 3 && "italic",
        rank === 1 ? "text-primary" : rank === 2 ? "text-muted-foreground" : rank === 3 ? "text-muted-foreground/80" : "text-muted-foreground/70",
        className,
      )}
    >
      {rank}
    </span>
  );
}

/**
 * 이어보기 줄. lead가 있으면 첫 방을 크게 두고 마지막 대사와 오늘 남은 무료 답변을 함께 보여 준다.
 * 원문과 방 제목은 분석용 이름에 포함하지 않는다.
 */
export function ResumeRow({ items, title, lead }: { items: ResumeItem[]; title?: string; lead?: ResumeLead | null }) {
  const prefix = useId();
  if (!items.length) return null;
  const rest = lead ? items.slice(1) : items;
  return (
    <section aria-label={title ?? "이어보기"} className="min-w-0 border-b border-border/70 pb-3 lg:pb-4">
      {title && <SectionHead title={title} href="/chats" />}
      <div className={cn(lead && "flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:gap-8")}>
        {lead && <LeadResume item={items[0]} lead={lead} />}
        {rest.length > 0 && (
          <HScroll label="최근 대화" className={cn("items-center gap-4 pr-3 lg:gap-8", title && "mt-3")}>
            {!title && (
              <Link href="/chats" className="hidden shrink-0 items-center gap-1 font-semibold text-primary lg:flex">
                {lead ? "다른 대화" : "이어보기"} <ChevronRight className="size-4" />
              </Link>
            )}
            {rest.map((r, index) => (
              <Link key={r.roomId} href={`/chat/${r.roomId}`} prefetch={false}
                aria-label="대화 이어하기"
                aria-labelledby={`${prefix}-room-${index}`}
                className="relative flex w-[13.5rem] shrink-0 snap-start items-center gap-2.5 rounded-lg hover:text-primary focus-visible:-outline-offset-2 lg:w-[17rem]">
                <AvatarImg src={r.imageUrl} name={r.name} className="size-[41px] object-top lg:size-11" />
                <span className="min-w-0 flex-1" id={`${prefix}-room-${index}`}>
                  <span className="block truncate text-[15px] font-semibold lg:text-base">{r.name}</span>{" "}
                  <span className="block truncate text-[13px] text-muted-foreground lg:text-sm">
                    {resumeLabel(r.resumeHint) ? <span className="font-medium text-primary">★ {resumeLabel(r.resumeHint)} · </span> : null}
                    {r.title || r.scenario || relativeTime(r.lastMessageAt)}
                  </span>{" "}
                  <span className="sr-only">대화 이어하기</span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0" />
              </Link>
            ))}
          </HScroll>
        )}
      </div>
    </section>
  );
}

const leadCard = "flex min-w-0 items-center gap-3 rounded-2xl border bg-card p-3 hover:border-primary/50 focus-visible:-outline-offset-2 lg:w-[27rem] lg:shrink-0";
const leadAction = "bg-brand shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold text-white";

function LeadResume({ item, lead }: { item: ResumeItem; lead: ResumeLead }) {
  const id = useId();
  const { last, free } = lead;
  const pinned = resumeLabel(item.resumeHint);
  return (
    <Link href={`/chat/${item.roomId}`} prefetch={false} className={leadCard}
      aria-label="마지막 대화 이어하기" aria-labelledby={`${id}-name ${id}-action`} aria-describedby={`${id}-more`}>
      <AvatarImg src={item.imageUrl} name={item.name} className="size-14 object-top" />
      <span className="min-w-0 flex-1">
        <span id={`${id}-name`} className="flex items-center gap-1.5 text-[15px] font-semibold lg:text-base">
          <span className="truncate">{item.name}</span>
          {pinned && <Star aria-label={pinned} className="size-3.5 shrink-0 fill-current text-primary" />}
        </span>
        <span id={`${id}-more`} className="block" data-track-mask>
          <span className="line-clamp-2 text-[13px] leading-snug [overflow-wrap:anywhere] lg:text-sm">
            {last?.line ? <>{last.mine && <span className="text-muted-foreground">나: </span>}{last.quoted ? `“${last.line}”` : last.line}</>
              : item.title || item.scenario}
          </span>
          {free > 0 && <span className="mt-0.5 block text-xs font-semibold text-primary">오늘 무료 {free}회</span>}
        </span>
      </span>
      <span id={`${id}-action`} className={leadAction}>이어가기</span>
    </Link>
  );
}

/** 가입하지 않고 대화하다 나간 사람이 같은 브라우저로 돌아왔을 때 */
export function GuestResume({ trial }: { trial: { path: string; name: string; imageUrl: string | null; left: number } }) {
  return (
    <Link href={trial.path} prefetch={false} className={leadCard} data-track-mask aria-label="체험 대화 이어하기">
      <AvatarImg src={trial.imageUrl} name={trial.name} className="size-14 object-top" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold lg:text-base">{trial.name}</span>
        <span className="block text-[13px] text-muted-foreground lg:text-sm">
          {trial.left > 0 ? <span className="font-semibold text-primary">무료 {trial.left}회 남았어요</span> : "가입하면 이어져요"}
        </span>
      </span>
      <span className={leadAction}>이어가기</span>
    </Link>
  );
}

export function CoverRow({ title, description, href, items, ranked, liked, priority }: {
  title: string;
  description?: string;
  href?: string;
  items: CharacterCardData[];
  ranked?: boolean;
  liked?: boolean;
  priority?: boolean;
}) {
  if (!items.length) return null;
  return (
    <section aria-label={title} className="min-w-0">
      <HScroll posters label={title} heading={<SectionHead title={title} description={description} href={href} />}>
        {items.map((c, i) => (
          <CoverCard
            key={c.id}
            c={c}
            priority={priority && i < 2}
            rank={ranked ? i + 1 : undefined}
            liked={liked}
          />
        ))}
      </HScroll>
    </section>
  );
}
