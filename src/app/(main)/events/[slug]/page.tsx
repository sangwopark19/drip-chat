import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AdHomeRecovery } from "@/components/events/ad-home-recovery";
import { EventBody } from "@/components/events/event-body";
import { christmasCoupon } from "@/components/events/gift-offer";
import { ChristmasGiftCard } from "@/components/store/christmas-gift-card";
import { couponVerification } from "@/components/store/coupon-link";
import { Skeleton } from "@/components/ui/skeleton";
import { christmasGift } from "@/lib/coupon-gifts";
import { rewardClaimCount, rewardClaimedAt } from "@/lib/event-rewards";
import { liveEvents } from "@/lib/event-store";
import { findEvent, openChoices, rewardPhase, type SiteEvent } from "@/lib/events";
import { mailEnabled } from "@/lib/mail";
import { getCurrentUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { RewardCard, type RewardState } from "./reward-card";

/*
 * 이벤트 페이지. 그림, 제목과 기간, 지금 안내, 받기 카드(혜택이 있을 때), 안내 묶음, 버튼 순.
 * 누구나 볼 수 있고, 받기와 만들기는 로그인한 계정만 한다.
 */

export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await connection();
  const event = findEvent(slug, new Date(), await liveEvents());
  if (!event) return { title: "이벤트" };
  // 공유 미리보기. 따로 만든 1200 × 630 그림이 생기면 그것을 쓴다(기획 44 §4).
  return { title: event.title, description: event.summary, openGraph: { title: event.title, description: event.summary, images: [event.image.src] } };
}

export default function EventPage({ params, searchParams }: PageProps<"/events/[slug]">) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-8">
      <AdHomeRecovery />
      <Link href="/events" className="-my-3 flex min-h-11 w-fit items-center gap-0.5 px-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> 이벤트
      </Link>
      <Suspense fallback={<Skeleton className="aspect-[16/9] w-full rounded-2xl" />}>
        <EventContent params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function EventContent({ params, searchParams }: Pick<PageProps<"/events/[slug]">, "params" | "searchParams">) {
  const [{ slug }, me] = await Promise.all([params, getCurrentUser()]);
  // 로그인 확인(쿠키) 뒤라 요청 시각으로 판정한다.
  const now = new Date();
  const event = findEvent(slug, now, await liveEvents());
  if (!event) notFound();
  const needsVerify = mailEnabled() && !me?.emailVerified;
  // 여기서는 상태만 읽는다. 쿠폰은 화면이 보인 뒤 카드가 서버 액션으로 받는다.
  const offer = event.slug === "christmas-gift" ? await christmasGift(me?.id ?? null, needsVerify, now) : null;
  const sp = await searchParams;
  const gift = offer
    ? {
        actionHref: christmasCoupon(event, now)?.href,
        card: (
          <ChristmasGiftCard offer={offer} place="event" auto email={needsVerify ? me?.email : undefined} chargeHref="/store"
            verification={couponVerification(sp.verify, sp.error)} signupBonus={!me && (await getSetting("signupBonusEnabled"))} />
        ),
      }
    : undefined;
  return (
    <EventBody
      event={event}
      now={now}
      priority
      gift={gift}
      reward={event.reward && <RewardSection event={event} userId={me?.id ?? null} now={now} />}
    />
  );
}

async function RewardSection({ event, userId, now }: { event: SiteEvent; userId: string | null; now: Date }) {
  const reward = event.reward!;
  const [claimedAt, count] = await Promise.all([userId ? rewardClaimedAt(userId, reward) : null, rewardClaimCount(reward)]);
  const phase = rewardPhase(reward, now);
  const choices = openChoices(reward, now);
  const state: RewardState = claimedAt
    ? "claimed"
    : phase === "upcoming"
      ? "upcoming"
      : phase === "ended" || count >= reward.cap || choices.length === 0
        ? "closed"
        : userId
          ? "open"
          : "guest";
  if (now > reward.expiresAt) return null;
  return (
    <RewardCard
      slug={event.slug}
      state={state}
      title={reward.label}
      amount={reward.amount}
      question={reward.question}
      choices={choices}
      notes={reward.notes}
      done={reward.done}
      loginHref={`/login?next=${encodeURIComponent(`/events/${event.slug}`)}`}
    />
  );
}
