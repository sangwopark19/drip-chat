import { useId, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { CharacterCard as CoverCard, PairingBadge } from "@/components/character/character-card";
import { AvatarImg } from "@/components/common/avatar-img";
import { HScroll } from "@/components/common/h-scroll";
import { resumeLabel } from "@/lib/resume-hint";
import { relativeTime } from "@/lib/format";
import { pairingBadges } from "@/lib/pairing";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { ResumeItem } from "@/lib/queries/home";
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

/** 원문과 방 제목은 분석용 이름에 포함하지 않는다. */
export function ResumeRow({ items, title }: { items: ResumeItem[]; title?: string }) {
  const prefix = useId();
  if (!items.length) return null;
  return (
    <section aria-label={title ?? "이어보기"} className="min-w-0 border-b border-border/70 pb-3 lg:pb-4">
      {title && <SectionHead title={title} href="/chats" />}
      <HScroll label="최근 대화" className={cn("items-center gap-4 pr-3 lg:gap-8", title && "mt-3")}>
        {!title && (
          <Link href="/chats" className="hidden shrink-0 items-center gap-1 font-semibold text-primary lg:flex">
            이어보기 <ChevronRight className="size-4" />
          </Link>
        )}
        {items.map((r, index) => (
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
    </section>
  );
}

export function CoverRow({ title, description, href, items, ranked, liked, priority, mobileOmit }: {
  title: string;
  description?: string;
  href?: string;
  items: CharacterCardData[];
  ranked?: boolean;
  liked?: boolean;
  priority?: boolean;
  mobileOmit?: ReadonlySet<string>;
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
            className={mobileOmit?.has(c.id) ? "max-sm:hidden" : undefined}
          />
        ))}
      </HScroll>
    </section>
  );
}
