import type { ReactNode } from "react";
import Link from "next/link";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { currentUpdate, eventPhase, visibleActions, type SiteEvent } from "@/lib/events";
import { cn } from "@/lib/utils";

/*
 * 이벤트 페이지 본문. 그림, 제목과 기간, 지금 안내, 받기 카드 자리, 안내 묶음, 버튼 순.
 * 이벤트 페이지(app/(main)/events/[slug])와 관리 화면 편집 미리 보기가 함께 쓴다.
 */
export function EventBody({ event, now, reward, priority, gift }: {
  event: SiteEvent;
  now: Date;
  reward?: ReactNode;
  priority?: boolean;
  /** 쿠폰을 바로 받는 카드. 있으면 같은 일을 하는 아래쪽 버튼(actionHref)은 숨긴다. */
  gift?: { card: ReactNode; actionHref?: string };
}) {
  const update = currentUpdate(event, now);
  const actions = visibleActions(event, now);
  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={event.image.src}
      alt={event.image.alt}
      width={event.image.width}
      height={event.image.height}
      fetchPriority={priority ? "high" : undefined}
      className="aspect-[16/9] w-full bg-muted object-cover"
    />
  );
  return (
    <>
      <header className={cn("flex flex-col overflow-hidden rounded-3xl", CARD)}>
        {image}
        {gift && <div className="border-b border-border/60 px-3 py-3">{gift.card}</div>}
        <div className="flex flex-col gap-1.5 px-5 py-5">
          <h1 className="text-xl font-bold tracking-tight">{event.title}</h1>
          <p className="text-sm text-muted-foreground">{event.periodLabel}</p>
          {/* 받기 카드가 같은 내용을 숫자로 보여 준다. */}
          {!gift && <p className="pt-1 text-[15px] leading-relaxed">{event.summary}</p>}
        </div>
      </header>
      {update && (
        <p role="status" className="rounded-2xl bg-primary/[0.08] px-4 py-3 text-sm font-medium text-primary">
          {update}
        </p>
      )}
      {reward}
      {event.blocks.map((block, i) => (
        <section key={i} className={cn("flex flex-col gap-2 rounded-3xl px-5 py-5", CARD)}>
          <h2 className="text-[15px] font-semibold">{block.heading}</h2>
          <ul className="flex flex-col gap-1.5 text-sm leading-relaxed text-foreground/85">
            {block.lines.map((line, j) => (
              <li key={j} className="flex gap-2">
                <span aria-hidden className="text-muted-foreground">·</span>
                <span className="min-w-0 break-keep">{line}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {eventPhase(event, now) !== "ended" && actions.length > 0 && (
        <div className="flex flex-col gap-2">
          {actions.map((a, i) => gift && a.href === gift.actionHref ? null : (
            <Button key={i} asChild variant={a.primary ? "default" : "outline"} className={cn("h-11 font-semibold", a.primary && "bg-primary text-primary-foreground")}>
              <Link href={a.href} data-track={gift && a.href.startsWith("/tags/") ? "ad_gift_exhibit" : undefined}>{a.label}</Link>
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
