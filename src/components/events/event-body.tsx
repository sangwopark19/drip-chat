import type { ReactNode } from "react";
import Link from "next/link";
import { CARD } from "@/components/home/home-sections";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { currentUpdate, eventPhase, visibleActions, type SiteEvent } from "@/lib/events";
import { cn } from "@/lib/utils";

/*
 * 이벤트 페이지 본문. 제목과 기간, 그림과 가장 중요한 버튼, 지금 안내, 받기 카드 자리, 안내 묶음, 나머지 버튼 순.
 * 가장 중요한 버튼은 그림 바로 아래에 둔다. 안내 묶음 뒤에 두면 휴대폰에서 떠 있는 하단 메뉴에 걸리거나 화면 밖으로 밀린다.
 * 이벤트 페이지(app/(main)/events/[slug])와 관리 화면 편집 미리 보기가 함께 쓴다.
 */
export function EventBody({ back, event, now, reward, priority, gift }: {
  /** 한 단계 위 화면. 관리 화면 미리 보기에는 없다 */
  back?: { href: string; label: string };
  event: SiteEvent;
  now: Date;
  reward?: ReactNode;
  priority?: boolean;
  /** 쿠폰을 바로 받는 카드. 있으면 같은 일을 하는 아래쪽 버튼(actionHref)은 숨긴다. */
  gift?: { card: ReactNode; actionHref?: string };
}) {
  const update = currentUpdate(event, now);
  // 쿠폰을 바로 받는 카드가 있으면 같은 일을 하는 버튼은 숨긴다.
  const actions = eventPhase(event, now) === "ended" ? [] : visibleActions(event, now).filter((a) => !gift || a.href !== gift.actionHref);
  const primary = actions.find((a) => a.primary);
  const others = actions.filter((a) => a !== primary);
  const track = (href: string) => (gift && href.startsWith("/tags/") ? "ad_gift_exhibit" : undefined);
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
      <PageHeader title={event.title} back={back} description={event.periodLabel} />
      <section aria-label={event.title} className={cn("flex flex-col overflow-hidden rounded-card", CARD)}>
        {image}
        {gift && <div className="p-3">{gift.card}</div>}
        {/* 받기 카드가 같은 내용을 숫자로 보여 준다. */}
        {(!gift || primary) && (
          <div className={cn("flex flex-col gap-4 p-4 sm:p-5", gift && "pt-0 sm:pt-0")}>
            {!gift && <p className="text-body break-keep">{event.summary}</p>}
            {/* 혜택을 받는 카드가 따로 있으면 채운 버튼은 그 카드에 하나만 둔다 */}
            {primary && (
              <Button asChild size={reward ? "lg" : "cta"} variant={reward ? "outline" : "default"}>
                <Link href={primary.href} data-track={track(primary.href)}>{primary.label}</Link>
              </Button>
            )}
          </div>
        )}
      </section>
      {update && (
        <p role="status" className="rounded-card bg-primary/[0.08] px-4 py-3 text-sub font-medium text-primary">
          {update}
        </p>
      )}
      {reward}
      {event.blocks.map((block, i) => (
        <section key={i} className={cn("flex flex-col gap-2 rounded-card p-4 sm:p-5", CARD)}>
          <h2 className="text-title">{block.heading}</h2>
          <ul className="flex flex-col gap-1.5 text-body text-foreground/85">
            {block.lines.map((line, j) => (
              <li key={j} className="flex gap-2">
                <span aria-hidden className="text-muted-foreground">·</span>
                <span className="min-w-0 break-keep">{line}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {others.length > 0 && (
        <div className="flex flex-col gap-2">
          {others.map((a, i) => (
            <Button key={i} asChild size="lg" variant="outline">
              <Link href={a.href} data-track={track(a.href)}>{a.label}</Link>
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
