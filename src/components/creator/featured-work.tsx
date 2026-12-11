import Link from "next/link";
import { MessageCircle, Quote } from "lucide-react";
import { CARD, Marks, Pairings, SectionHead, Thumb } from "@/components/home/home-sections";
import { publicIntro } from "@/lib/character-intro";
import { compactNumber } from "@/lib/format";
import type { QuotedCard } from "@/lib/queries/home";
import { cn } from "@/lib/utils";

/*
 * 제작자 프로필의 대표작: 대화 수 1위 작품을 홈 대사 카드(components/home/home-sections.tsx QuoteCard) 결로 크게 세운다.
 * 좁은 화면은 대사 → 표지·이름 → 버튼 순서로 쌓고, 넓은 화면은 표지 | 이름·대사 | 버튼으로 가로로 놓는다.
 * 고를 대사가 없는 작품은 소개 글을 보여 준다. 강조색 버튼은 머리의 팔로우가 쓰므로 대화 버튼은 옅은 바탕을 쓴다.
 * 이름·대사의 명조는 페이지 바깥의 homeSerif.variable로 켠다.
 */

const AREAS =
  "grid-cols-[auto_minmax(0,1fr)] [grid-template-areas:'quote_quote''thumb_info''cta_cta'] md:grid-cols-[auto_minmax(0,1fr)_auto] md:[grid-template-areas:'thumb_info_cta''thumb_quote_cta']";

export function FeaturedWork({ c }: { c: QuotedCard }) {
  return (
    <section className="flex flex-col gap-3 lg:gap-4">
      <SectionHead title="대표작" />
      <Link
        href={`/character/${c.id}`}
        prefetch={false}
        className={cn(
          "group relative grid gap-x-4 gap-y-5 overflow-hidden rounded-3xl p-5 transition hover:shadow-lg md:gap-x-6 md:gap-y-3 md:p-6 lg:gap-x-8 lg:p-7",
          AREAS,
          CARD,
        )}
      >
        <Quote aria-hidden className="absolute left-4 top-4 size-10 fill-muted text-muted md:hidden" />
        <div className="relative pt-6 [grid-area:quote] md:self-start md:pt-0">
          <p
            className={cn(
              "font-serif tracking-tight",
              c.quote ? "line-clamp-3 text-[21px] leading-[1.4] lg:text-2xl" : "line-clamp-3 text-[15px] leading-relaxed text-foreground/80",
            )}
          >
            {c.quote ? `“${c.quote}”` : publicIntro(c.description, c.name)}
          </p>
        </div>
        <Thumb
          src={c.imageUrl}
          className="h-20 w-[60px] self-center rounded-lg border border-black/5 [grid-area:thumb] md:h-36 md:w-[108px] md:rounded-xl lg:h-40 lg:w-[120px]"
        />
        <div className="flex min-w-0 flex-col justify-center gap-1 [grid-area:info] md:justify-end">
          <p className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-serif text-lg font-bold transition group-hover:text-primary lg:text-xl">{c.name}</span>
            <Pairings pairing={c.pairing} />
            <Marks c={c} />
          </p>
          <p className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground lg:text-sm">
            <span className="flex shrink-0 items-center gap-1">
              <MessageCircle aria-hidden className="size-3.5" />
              {compactNumber(c.chatCount)}
            </span>
            {c.tags.length > 0 && (
              <span className="truncate">
                {c.tags
                  .slice(0, 3)
                  .map((t) => `#${t}`)
                  .join(" ")}
              </span>
            )}
          </p>
        </div>
        <span className="flex h-12 items-center justify-center gap-2 rounded-xl bg-accent px-7 text-[15px] font-bold text-accent-foreground transition [grid-area:cta] group-hover:bg-accent/70 md:self-center">
          <MessageCircle aria-hidden className="size-[18px]" /> 대화 시작하기
        </span>
      </Link>
    </section>
  );
}

export function FeaturedWorkSkeleton() {
  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      <div className="h-5 w-16 animate-pulse rounded bg-muted" />
      <div className="h-[300px] animate-pulse rounded-3xl bg-muted md:h-[200px] lg:h-[220px]" />
    </div>
  );
}
