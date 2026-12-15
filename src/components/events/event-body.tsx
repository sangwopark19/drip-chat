import type { ReactNode } from "react";
import Link from "next/link";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import { currentUpdate, eventPhase, visibleActions, type SiteEvent } from "@/lib/events";
import { cn } from "@/lib/utils";
import type { giftOffer } from "./gift-offer";

/*
 * 이벤트 페이지 본문. 그림, 제목과 기간, 지금 안내, 받기 카드 자리, 안내 묶음, 버튼 순.
 * 이벤트 페이지(app/(main)/events/[slug])와 관리 화면 편집 미리 보기가 함께 쓴다.
 */
type GiftOffer = ReturnType<typeof giftOffer>;

function GiftButton({ gift }: { gift: GiftOffer }) {
  return (
    <Button asChild className="bg-brand h-11 rounded-xl font-semibold text-white">
      <Link href={gift.href} data-track="ad_gift_coupon">{gift.label}</Link>
    </Button>
  );
}

export function EventBody({ event, now, reward, priority, gift }: {
  event: SiteEvent;
  now: Date;
  reward?: ReactNode;
  priority?: boolean;
  gift?: GiftOffer;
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
        {gift ? (
          <>
            <Link href={gift.href} aria-label={gift.label} data-track="ad_gift_coupon" className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
              {image}
            </Link>
            <div className="flex flex-col gap-2 border-b border-border/60 px-4 py-4 text-center">
              <p className="break-keep text-sm font-semibold">쿠폰 등록 후 첫 충전 때 최대 5만 {POINT_NAME} 더</p>
              <GiftButton gift={gift} />
              <p className="break-keep text-[13px] leading-relaxed text-muted-foreground">
                {gift.signupBonus && <strong className="block font-semibold text-primary">신규 가입 즉시 {SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME} 지급</strong>}
                {gift.needsVerify ? "쿠폰은 이메일 인증 후 상점에서 등록해 주세요." : "상점에서 미리 입력된 코드를 확인하고 등록해 주세요."}
              </p>
              {gift.loginHref && (
                <Link href={gift.loginHref} data-track="ad_gift_coupon" className="-my-2 self-center px-3 py-3 text-[13px] font-medium underline underline-offset-4">
                  이미 가입하셨다면 로그인
                </Link>
              )}
            </div>
          </>
        ) : image}
        <div className="flex flex-col gap-1.5 px-5 py-5">
          <h1 className="text-xl font-bold tracking-tight">{event.title}</h1>
          <p className="text-sm text-muted-foreground">{event.periodLabel}</p>
          <p className="pt-1 text-[15px] leading-relaxed">{event.summary}</p>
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
          {actions.map((a, i) => gift && a.href === gift.actionHref ? (
            <GiftButton key={i} gift={gift} />
          ) : (
            <Button key={i} asChild variant={a.primary ? "default" : "outline"} className={cn("h-11 rounded-xl font-semibold", a.primary && "bg-brand text-white")}>
              <Link href={a.href} data-track={gift && a.href.startsWith("/tags/") ? "ad_gift_exhibit" : undefined}>{a.label}</Link>
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
