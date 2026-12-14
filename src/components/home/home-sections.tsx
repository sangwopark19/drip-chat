import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, CirclePlay, Flame, Heart, MessageCircle, Quote } from "lucide-react";
import { PairingBadge } from "@/components/character/character-card";
import { AvatarImg } from "@/components/common/avatar-img";
import { HScroll } from "@/components/common/h-scroll";
import { CardLikeToggle } from "@/components/discover/card-like-toggle";
import { MobileFold } from "@/components/home/mobile-fold";
import { cardBlurb } from "@/lib/character-intro";
import { compactNumber, isNew, relativeTime } from "@/lib/format";
import { pairingBadges } from "@/lib/pairing";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { QuotedCard, ResumeItem } from "@/lib/queries/home";
import { cn } from "@/lib/utils";

/*
 * 홈 화면 섹션. 섹션마다 하는 일에 맞는 모양을 쓴다:
 * 최근 대화는 이어하기 카드, 추천은 대사 카드, 순위는 세로 목록, 나머지는 표지 줄, 찜은 작은 칩.
 * 캐릭터 이름과 대사는 명조(font-serif, lib/fonts.ts)로 세운다.
 * 탐색 탭(components/discover/tab-board.tsx)도 같은 카드·줄(QuoteCard·RankRow·CoverCard)을 쓴다.
 */

/** 흰 카드 바탕 (이어하기·대사·찜 카드, 제작자 프로필의 대표작 카드) */
export const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

/** 가로 줄의 첫 카드가 화면 가장자리에 붙지 않도록, 스냅 위치를 줄의 안쪽 여백만큼 들인다 */
const ROW = "scroll-px-4 sm:scroll-px-6";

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
    <div className="flex items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="flex min-w-0 items-center gap-1.5 text-base font-bold tracking-tight lg:text-xl">
          <span className="truncate">{title}</span>
          {mark}
        </h2>
        {description && <p className="truncate text-xs text-muted-foreground lg:text-sm">{description}</p>}
      </div>
      {href && (
        <Link href={href} className="-my-3 flex shrink-0 items-center py-3 text-xs text-muted-foreground hover:text-foreground lg:text-sm">
          {linkLabel} <ChevronRight className="size-4" />
        </Link>
      )}
    </div>
  );
}

/** 표지 그림 조각. 표지는 아래쪽에 제목 글자가 있어서 작은 칸에는 위쪽(얼굴)을 맞춘다 */
export function Thumb({ src, className }: { src: string | null; className?: string }) {
  return (
    <span className={cn("block shrink-0 overflow-hidden bg-muted", className)}>
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="size-full object-cover object-top" />
      )}
    </span>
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

function ChatCount({ count }: { count: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <MessageCircle aria-hidden className="size-3" />
      {compactNumber(count)}
    </span>
  );
}

function LikeCount({ count }: { count: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Heart aria-hidden className="size-3" />
      <span className="sr-only">좋아요</span>
      {compactNumber(count)}
    </span>
  );
}

// ── 최근 대화한 캐릭터: 이어하기 카드 ───────────────────────────────────

/** 누르면 그 대화방으로 바로 돌아간다. 마지막 대사와 시각으로 어디까지 했는지 떠올리게 한다. 마이페이지는 제목만 바꿔 쓴다 */
export function ResumeRow({ items, title = "최근 대화한 캐릭터" }: { items: ResumeItem[]; title?: string }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3 lg:gap-5">
      <SectionHead title={title} href="/chats" />
      <HScroll className={cn(ROW, "-my-2 py-2")}>
        {items.map((r) => (
          <Link
            key={r.roomId}
            href={`/chat/${r.roomId}`}
            prefetch={false}
            aria-label={`${r.name} 대화 이어하기`}
            className={cn(
              "group flex w-[264px] shrink-0 snap-start items-center gap-3 rounded-2xl p-2.5 transition hover:shadow-md lg:w-[calc((100%_-_2.25rem)_/_4)] lg:gap-3.5 lg:rounded-[20px] lg:p-4",
              CARD,
            )}
          >
            <AvatarImg src={r.imageUrl} name={r.name} className="size-12 border border-border/60 object-top lg:size-14" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-serif text-sm font-semibold lg:text-base">{r.name}</span>
                <Pairings pairing={r.pairing} />
              </p>
              {r.line && (
                <p className={cn("truncate text-xs text-muted-foreground lg:text-[13px]", r.quoted && "font-serif tracking-tight")}>
                  {r.quoted ? `“${r.line}”` : r.line}
                </p>
              )}
              <time dateTime={r.lastMessageAt.toISOString()} className="text-[11px] text-muted-foreground">
                {relativeTime(r.lastMessageAt)}
              </time>
            </div>
            <CirclePlay aria-hidden className="size-7 shrink-0 text-muted-foreground/35 transition group-hover:text-primary lg:size-8" />
          </Link>
        ))}
      </HScroll>
    </section>
  );
}

// ── 추천: 대사 카드 ─────────────────────────────────────────────────────

/** 캐릭터의 대사 한 줄을 크게 세운다. 고를 대사가 없는 캐릭터는 소개 글을 보여 준다. 첫 카드만 강조 버튼을 쓴다 */
export function QuotePicks({ title, description, items }: { title: string; description?: string; items: QuotedCard[] }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3 lg:gap-5">
      <SectionHead title={title} description={description} />
      <HScroll className={cn(ROW, "-my-3 py-3 lg:gap-6")}>
        {items.map((c, i) => (
          <QuoteCard
            key={c.id}
            c={c}
            primary={i === 0}
            className={cn("lg:w-[calc((100%_-_3rem)_/_3)]", items.length === 1 ? "w-full" : "w-[86%] sm:w-[56%]")}
          />
        ))}
      </HScroll>
    </section>
  );
}

/**
 * 대사 카드 한 장. 대사 위에 큰 따옴표를 깔고, rank를 넘기면 따옴표 자리에 명조 순위 숫자를 세운다 (탐색 탭의 1~3위).
 * primary면 강조 버튼을 쓴다. 너비는 className으로 정한다.
 */
export function QuoteCard({ c, rank, primary, className }: { c: QuotedCard; rank?: number; primary?: boolean; className?: string }) {
  return (
    <Link
      href={`/character/${c.id}`}
      prefetch={false}
      className={cn(
        "group relative flex shrink-0 snap-start flex-col gap-5 overflow-hidden rounded-3xl p-5 transition hover:shadow-lg lg:gap-6 lg:p-7",
        className,
        CARD,
      )}
    >
      {rank === undefined ? (
        <Quote aria-hidden className="absolute left-4 top-4 size-10 fill-muted text-muted lg:size-14" />
      ) : (
        <span className="-mb-2 flex items-baseline gap-1.5 lg:-mb-3">
          <RankNumber rank={rank} className="text-[40px] lg:text-5xl" />
          <span className="text-xs font-semibold text-muted-foreground">위</span>
        </span>
      )}
      {/* 최소 높이는 바깥에 둔다: 줄 수를 자른 글 상자가 더 높으면 잘린 다음 줄이 비쳐 보인다 */}
      <div className={cn("relative min-h-[6.6rem] lg:min-h-[7.4rem]", rank === undefined && "pt-6 lg:pt-7")}>
        <p
          className={cn(
            "font-serif tracking-tight",
            c.quote ? "line-clamp-3 text-[21px] leading-[1.4] lg:text-[22px]" : "line-clamp-4 text-[15px] leading-relaxed text-foreground/80",
          )}
        >
          {c.quote ? `“${c.quote}”` : cardBlurb(c)}
        </p>
      </div>
      <div className="relative flex items-center gap-4">
        <Thumb src={c.imageUrl} className="h-20 w-[60px] rounded-lg border border-black/5 lg:h-28 lg:w-[84px] lg:rounded-xl" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-serif text-lg font-bold lg:text-xl">{c.name}</span>
            <Pairings pairing={c.pairing} />
            <Marks c={c} />
          </p>
          <p className="truncate text-xs text-muted-foreground lg:text-sm">{c.creatorName}</p>
          {c.tags.length > 0 && (
            <p className="flex h-[22px] flex-wrap gap-1 overflow-hidden">
              {c.tags.slice(0, 3).map((t) => (
                <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[11px] leading-[18px] text-muted-foreground">
                  #{t}
                </span>
              ))}
            </p>
          )}
        </div>
      </div>
      <span
        className={cn(
          "relative mt-auto flex h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-bold transition",
          primary ? "bg-brand text-white shadow-md shadow-primary/20" : "bg-accent text-accent-foreground group-hover:bg-accent/70",
        )}
      >
        <MessageCircle aria-hidden className="size-[18px]" /> 대화 시작하기
      </span>
    </Link>
  );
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

// ── 순위: 세로 목록 ─────────────────────────────────────────────────────

/** 좁은 화면에서는 이 순위까지만 먼저 보여 준다 */
const RANK_FOLD = 5;

/** 큰 명조 숫자가 붙은 순위 목록. 넓은 화면에서는 두 단(1~5위, 6~10위)으로 나눈다 */
export function RankList({ title, description, href, items }: { title: string; description?: string; href?: string; items: QuotedCard[] }) {
  if (!items.length) return null;
  const head = items.slice(0, RANK_FOLD);
  const rest = items.slice(RANK_FOLD);
  return (
    <section className="flex flex-col gap-3 lg:gap-5">
      <SectionHead
        title={title}
        description={description}
        href={href}
        mark={<Flame aria-hidden className="size-4 shrink-0 fill-rose-500 text-rose-500 lg:size-5" />}
      />
      <div className="flex flex-col gap-1 lg:grid lg:grid-flow-col lg:grid-cols-2 lg:grid-rows-5 lg:gap-x-12">
        {head.map((c, i) => (
          <RankRow key={c.id} c={c} rank={i + 1} />
        ))}
        {rest.length > 0 && (
          <MobileFold label={`${RANK_FOLD + 1}~${items.length}위 더 보기`}>
            {rest.map((c, i) => (
              <RankRow key={c.id} c={c} rank={i + 1 + RANK_FOLD} />
            ))}
          </MobileFold>
        )}
      </div>
    </section>
  );
}

/** 순위 줄에 더 보여 줄 것 (탐색 탭). 홈은 기본값(표시 안 함·대화 수)을 쓴다 */
export type RankRowExtras = {
  /** 제작자 이름 */
  creator?: boolean;
  /** 오른쪽 수치: 대화 수(기본) 또는 좋아요 수 */
  metric?: "chats" | "likes";
  /** 공개 7일 안의 작품에 NEW 표시 */
  fresh?: boolean;
};

export function RankRow({ c, rank, extras = {} }: { c: QuotedCard; rank: number; extras?: RankRowExtras }) {
  return (
    <Link
      href={`/character/${c.id}`}
      prefetch={false}
      className="group flex min-w-0 items-center gap-3.5 rounded-2xl border border-transparent py-1.5 transition lg:gap-5 lg:p-3 lg:hover:border-border/60 lg:hover:bg-card lg:hover:shadow-sm"
    >
      <RankNumber rank={rank} className={cn("w-7 shrink-0 text-center lg:w-10", rank <= 3 ? "text-2xl lg:text-4xl" : "text-xl lg:text-[28px]")} />
      <Thumb src={c.imageUrl} className="size-[52px] rounded-xl border border-border/60 lg:size-[72px]" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-serif text-sm font-bold transition group-hover:text-primary lg:text-base">{c.name}</span>
          <Pairings pairing={c.pairing} />
          {extras.fresh && isNew(c.publishedAt) && (
            <span className="flex h-4 shrink-0 items-center rounded bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground">NEW</span>
          )}
          <Marks c={c} />
        </p>
        {/* 한 줄 소개가 있으면 그것을, 없으면 대사·소개 앞부분을 한 줄로 */}
        <p className={cn("truncate text-xs text-muted-foreground lg:text-sm", !c.tagline && c.quote && "font-serif tracking-tight")}>
          {c.quote && !c.tagline ? `“${c.quote}”` : cardBlurb(c)}
        </p>
        <p className="flex items-center gap-2 text-[11px] text-muted-foreground/80 lg:text-xs">
          <span className="truncate">
            {extras.creator && (
              <>
                <span className="text-muted-foreground">{c.creatorName}</span>
                {c.tags.length > 0 && <span aria-hidden> · </span>}
              </>
            )}
            {c.tags
              .slice(0, 2)
              .map((t) => `#${t}`)
              .join(" ")}
          </span>
          <span className="ml-auto">
            {extras.metric === "likes" ? <LikeCount count={c.likeCount} /> : <ChatCount count={c.chatCount} />}
          </span>
        </p>
      </div>
    </Link>
  );
}

// ── 표지 줄 ─────────────────────────────────────────────────────────────

/** 표지 중심 섹션 (운영자가 구성한 섹션·팔로잉 제작자 신작). 넓은 화면에서는 한 줄에 여섯 장이 보인다 */
export function CoverRow({ title, description, href, items }: { title: string; description?: string; href?: string; items: CharacterCardData[] }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3 lg:gap-5">
      <SectionHead title={title} description={description} href={href} />
      <HScroll className={cn(ROW, "lg:gap-5")}>
        {items.map((c) => (
          <CoverCard key={c.id} c={c} className="w-[38%] shrink-0 snap-start sm:w-[26%] md:w-[19%] lg:w-[calc((100%_-_6.25rem)_/_6)]" />
        ))}
      </HScroll>
    </section>
  );
}

/** showCreator를 끄면 맨 아래 줄의 제작자 이름을 뺀다 (한 제작자의 작품만 모인 제작자 프로필) */
/**
 * 표지 카드. liked를 넘기면(true/false) 표지 오른쪽 위에 좋아요 토글을 띄운다 (관심 캐릭터 화면).
 * 토글은 카드 링크와 겹치지 않도록 링크 바깥에 둔다.
 */
export function CoverCard({
  c,
  showCreator = true,
  liked,
  className,
}: {
  c: CharacterCardData;
  showCreator?: boolean;
  liked?: boolean;
  className?: string;
}) {
  const toggle = liked !== undefined;
  const card = (
    <Link href={`/character/${c.id}`} prefetch={false} className={cn("group flex min-w-0 flex-col", !toggle && className)}>
      <CoverCardContent c={c} showCreator={showCreator} toggle={toggle} />
    </Link>
  );
  if (liked === undefined) return card;
  return (
    <div className={cn("relative min-w-0", className)}>
      {card}
      <CardLikeToggle characterId={c.id} initialLiked={liked} className="absolute right-1.5 top-1.5 lg:right-2 lg:top-2" />
    </div>
  );
}

/** 링크·좋아요 동작을 제외한 실제 목록 카드. 저장 전에도 같은 배치와 글을 사용한다. */
export function CoverCardContent({
  c, showCreator = true, toggle = false,
}: {
  c: Omit<CharacterCardData, "id" | "creatorId" | "likeCount">;
  showCreator?: boolean;
  toggle?: boolean;
}) {
  const mark = "flex h-5 items-center rounded-md px-1.5 text-[10px] font-bold text-white";
  return (
    <>
      <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-black/5 bg-muted shadow-sm transition group-hover:shadow-md lg:rounded-[20px]">
        {c.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-[1.04]" />
        )}
        <div className={cn("absolute top-2 left-2 flex flex-wrap gap-1 lg:top-3 lg:left-3", toggle ? "right-11 lg:right-12" : "right-2 lg:right-3")}>
          {isNew(c.publishedAt) && <span className={cn(mark, "bg-primary text-primary-foreground")}>NEW</span>}
          {c.isOfficial && <span className={cn(mark, "bg-black/50 backdrop-blur")}>공식</span>}
          {c.isExclusive && <span className={cn(mark, "bg-violet-600")}>온리</span>}
          {c.isAdult && <span className={cn(mark, "bg-red-600")}>19</span>}
        </div>
      </div>
      <p className="mt-2.5 flex min-w-0 items-center gap-1.5 lg:mt-3.5">
        <span className="truncate font-serif text-sm font-bold transition group-hover:text-primary lg:text-base">{c.name}</span>
        <Pairings pairing={c.pairing} />
      </p>
      <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted-foreground lg:text-[13px]">{cardBlurb(c)}</p>
      {c.tags.length > 0 && (
        <p className="mt-1.5 truncate text-[11px] text-muted-foreground/80 lg:text-xs">
          {c.tags
            .slice(0, 2)
            .map((t) => `#${t}`)
            .join(" ")}
        </p>
      )}
      <p className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground lg:text-xs">
        {showCreator && <span className="truncate">{c.creatorName}</span>}
        <ChatCount count={c.chatCount} />
      </p>
    </>
  );
}

// ── 내가 찜한 캐릭터: 작은 칩 ───────────────────────────────────────────

/** 이미 아는 캐릭터라 표지를 크게 다시 보여 주지 않는다. 하트로 바로 뺄 수 있다 */
export function LikedRow({ items }: { items: CharacterCardData[] }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3 lg:gap-5">
      <SectionHead title="내가 찜한 캐릭터" href="/likes" />
      <HScroll className={cn(ROW, "-my-2 py-2")}>
        {items.map((c) => (
          <div
            key={c.id}
            className={cn("relative flex w-[204px] shrink-0 snap-start items-center rounded-2xl transition hover:shadow-md lg:w-[calc((100%_-_2.25rem)_/_4)]", CARD)}
          >
            {/* 좋아요 토글은 링크와 겹치지 않도록 링크 바깥에 둔다 */}
            <Link href={`/character/${c.id}`} prefetch={false} className="group flex min-w-0 flex-1 items-center gap-3 p-2.5 pr-11 lg:p-3 lg:pr-12">
              <Thumb src={c.imageUrl} className="size-12 rounded-xl border border-border/60 lg:size-14" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-serif text-sm font-bold transition group-hover:text-primary lg:text-[15px]">{c.name}</span>
                  <Pairings pairing={c.pairing} />
                </span>
                <span className="truncate text-[11px] text-muted-foreground lg:text-xs">{c.creatorName}</span>
              </span>
            </Link>
            <CardLikeToggle
              characterId={c.id}
              initialLiked
              className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-transparent text-muted-foreground backdrop-blur-none hover:bg-accent"
            />
          </div>
        ))}
      </HScroll>
    </section>
  );
}
