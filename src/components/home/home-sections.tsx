import { useId, type ReactNode } from "react";
import { IntentLink as Link } from "@/components/layout/intent-link";
import { ChevronRight } from "lucide-react";
import { CharacterCard as CoverCard, PairingBadge, type CardWork } from "@/components/character/character-card";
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

/** 묶음 제목. description에는 순위 기준처럼 짧은 한 줄만, href에는 전체보기 주소를 넣는다 */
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
  /** 제목 옆 작은 표시 (성인 작품의 19) */
  mark?: ReactNode;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="flex min-w-0 items-center gap-1.5 text-title font-bold">
          <span className="line-clamp-2 break-words">{title}</span>
          {mark}
        </h2>
        {description && <p className="text-sub text-subtle">{description}</p>}
      </div>
      {href && (
        <Link href={href} aria-label={`${title} ${linkLabel}`} className="flex min-h-11 shrink-0 items-center text-sub text-subtle hover:text-foreground">
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

/** 이름 옆 작은 표시 (공식·온리·19) */
export function Marks({ c }: { c: Pick<CharacterCardData, "isOfficial" | "isExclusive" | "isAdult"> }) {
  const mark = "flex h-4 shrink-0 items-center rounded px-1 text-xs font-bold leading-none";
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
        "font-bold leading-none",
        rank <= 3 && "italic",
        rank === 1 ? "text-primary" : rank === 2 ? "text-muted-foreground" : rank === 3 ? "text-subtle" : "text-subtle",
        className,
      )}
    >
      {rank}
    </span>
  );
}

const resumeCard = "flex min-h-16 min-w-0 items-center gap-3 rounded-card border bg-card px-3 py-2.5 hover:border-primary/50 focus-visible:-outline-offset-2";
const resumeAction = "shrink-0 text-sub font-bold whitespace-nowrap text-primary";

/** 홈 맨 앞의 이어하기 한 줄. 마지막 대사와 오늘 남은 무료 답변을 함께 보인다. 원문은 분석용 이름에 넣지 않는다 */
export function ResumeLine({ item, lead }: { item: ResumeItem; lead: ResumeLead | null }) {
  const id = useId();
  const last = lead?.last;
  const pinned = resumeLabel(item.resumeHint);
  return (
    <Link href={`/chat/${item.roomId}`} className={resumeCard}
      aria-label="마지막 대화 이어하기" aria-labelledby={`${id}-name ${id}-action`} aria-describedby={`${id}-more`}>
      <AvatarImg src={item.imageUrl} name={item.name} className="size-11 object-top" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span id={`${id}-name`} className="truncate text-sm font-bold">{item.name}</span>
          {!!lead?.free && <span className="shrink-0 text-label font-semibold text-subtle">오늘 무료 {lead.free}회</span>}
        </span>
        <span id={`${id}-more`} className="block truncate text-sub text-muted-foreground" data-track-mask>
          {pinned ? `★ ${pinned} · ` : ""}
          {last?.line ? `${last.mine ? "나: " : ""}${last.quoted ? `“${last.line}”` : last.line}`
            : item.title || item.scenario || relativeTime(item.lastMessageAt)}
        </span>
      </span>
      <span id={`${id}-action`} className={resumeAction}>이어서</span>
    </Link>
  );
}

/** 가입하지 않고 대화하다 나간 사람이 같은 브라우저로 돌아왔을 때 */
export function GuestResume({ trial }: { trial: { path: string; name: string; imageUrl: string | null; left: number } }) {
  return (
    <Link href={trial.path} className={resumeCard} data-track-mask aria-label="체험 대화 이어하기">
      <AvatarImg src={trial.imageUrl} name={trial.name} className="size-11 object-top" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold">{trial.name}</span>
        <span className="block truncate text-sub text-muted-foreground">{trial.left > 0 ? `무료 ${trial.left}회 남았어요` : "가입하면 이어져요"}</span>
      </span>
      <span className={resumeAction}>이어서</span>
    </Link>
  );
}

/** 최근 대화 여러 개를 옆으로 넘기는 줄 (마이). 원문과 방 제목은 분석용 이름에 포함하지 않는다. */
export function ResumeRow({ items, title }: { items: ResumeItem[]; title: string }) {
  const prefix = useId();
  if (!items.length) return null;
  return (
    <section aria-label={title} className="min-w-0 border-b pb-3 lg:pb-4">
      <SectionHead title={title} href="/chats" />
      <HScroll label={title} className="mt-2 items-center gap-4 pr-3 lg:gap-8">
        {items.map((r, index) => (
          <Link key={r.roomId} href={`/chat/${r.roomId}`}
            aria-label="대화 이어하기"
            aria-labelledby={`${prefix}-room-${index}`}
            className="flex w-[13.5rem] shrink-0 snap-start items-center gap-2.5 rounded-poster hover:text-primary focus-visible:-outline-offset-2 lg:w-[17rem]">
            <AvatarImg src={r.imageUrl} name={r.name} className="size-11 object-top" />
            <span className="min-w-0 flex-1" id={`${prefix}-room-${index}`}>
              <span className="block truncate text-body font-semibold">{r.name}</span>{" "}
              <span className="block truncate text-sub text-muted-foreground">
                {resumeLabel(r.resumeHint) ? <span className="font-medium text-primary">★ {resumeLabel(r.resumeHint)} · </span> : null}
                {r.title || r.scenario || relativeTime(r.lastMessageAt)}
              </span>{" "}
              <span className="sr-only">대화 이어하기</span>
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0" />
          </Link>
        ))}
      </HScroll>
    </section>
  );
}

/** 작품 가로 줄. 모든 화면의 추천·모음 줄이 이 모양을 쓴다. ranked는 순위 숫자를 표지 위에 붙인다 */
export function CoverRow({ title, description, href, items, ranked, priority }: {
  title: string;
  description?: string;
  href?: string;
  items: CardWork[];
  ranked?: boolean;
  priority?: boolean;
}) {
  if (!items.length) return null;
  return (
    <section aria-label={title} className="min-w-0">
      <HScroll posters label={title} heading={<SectionHead title={title} description={description} href={href} />}>
        {items.map((c, i) => (
          <CoverCard key={c.id} c={c} priority={priority && i < 2} rank={ranked ? i + 1 : undefined} />
        ))}
      </HScroll>
    </section>
  );
}
