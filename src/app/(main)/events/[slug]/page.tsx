import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { rewardClaimCount, rewardClaimedAt } from "@/lib/event-rewards";
import { currentUpdate, openChoices, eventPhase, findEvent, rewardPhase, visibleActions, type SiteEvent } from "@/lib/events";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { RewardCard, type RewardState } from "./reward-card";

/*
 * 이벤트 페이지. 그림, 제목과 기간, 지금 안내, 받기 카드(혜택이 있을 때), 안내 묶음, 버튼 순.
 * 누구나 볼 수 있고, 받기와 만들기는 로그인한 계정만 한다.
 */

export async function generateMetadata({ params }: PageProps<"/events/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  await connection();
  const event = findEvent(slug, new Date());
  if (!event) return { title: "이벤트" };
  // 공유 미리보기. 따로 만든 1200 × 630 그림이 생기면 그것을 쓴다(기획 44 §4).
  return { title: event.title, description: event.summary, openGraph: { title: event.title, description: event.summary, images: [event.image.src] } };
}

export default function EventPage({ params }: PageProps<"/events/[slug]">) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <Link href="/events" className="-my-3 flex w-fit items-center gap-0.5 px-1 py-3 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> 이벤트
      </Link>
      <Suspense fallback={<Skeleton className="aspect-[16/9] w-full rounded-3xl" />}>
        <EventContent params={params} />
      </Suspense>
    </div>
  );
}

async function EventContent({ params }: { params: PageProps<"/events/[slug]">["params"] }) {
  const [{ slug }, me] = await Promise.all([params, getCurrentUser()]);
  // 로그인 확인(쿠키) 뒤라 요청 시각으로 판정한다.
  const now = new Date();
  const event = findEvent(slug, now);
  if (!event) notFound();
  const update = currentUpdate(event, now);
  const actions = visibleActions(event, now);
  return (
    <>
      <header className={cn("flex flex-col overflow-hidden rounded-3xl", CARD)}>
        <Image src={event.image.src} alt={event.image.alt} width={event.image.width} height={event.image.height} priority className="aspect-[16/9] w-full object-cover" />
        <div className="flex flex-col gap-1.5 px-5 py-5">
          <h1 className="text-xl font-bold tracking-tight">{event.title}</h1>
          <p className="text-sm text-muted-foreground">{event.periodLabel}</p>
          <p className="pt-1 text-[15px] leading-relaxed">{event.summary}</p>
        </div>
      </header>
      {update && <p role="status" className="rounded-2xl bg-primary/[0.08] px-4 py-3 text-sm font-medium text-primary">{update}</p>}
      {event.reward && <RewardSection event={event} userId={me?.id ?? null} now={now} />}
      {event.blocks.map((block) => (
        <section key={block.heading} className={cn("flex flex-col gap-2 rounded-3xl px-5 py-5", CARD)}>
          <h2 className="text-[15px] font-semibold">{block.heading}</h2>
          <ul className="flex flex-col gap-1.5 text-sm leading-relaxed text-foreground/85">
            {block.lines.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden className="text-muted-foreground">·</span>
                <span className="min-w-0 break-keep">{line}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {eventPhase(event, now) !== "ended" && actions.length > 0 && (
        <div className="flex flex-col gap-2">
          {actions.map((a) => (
            <Button key={a.href} asChild variant={a.primary ? "default" : "outline"} className={cn("h-11 rounded-xl font-semibold", a.primary && "bg-brand text-white")}>
              <Link href={a.href}>{a.label}</Link>
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

async function RewardSection({ event, userId, now }: { event: SiteEvent; userId: string | null; now: Date }) {
  const reward = event.reward!;
  const [claimedAt, count] = await Promise.all([userId ? rewardClaimedAt(userId, reward) : null, rewardClaimCount(reward)]);
  const phase = rewardPhase(reward, now);
  const state: RewardState = claimedAt
    ? "claimed"
    : phase === "upcoming"
      ? "upcoming"
      : phase === "ended" || count >= reward.cap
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
      choices={openChoices(reward, now)}
      notes={reward.notes}
      done={reward.done}
      loginHref={`/login?next=${encodeURIComponent(`/events/${event.slug}`)}`}
    />
  );
}
