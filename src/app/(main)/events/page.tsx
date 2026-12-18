import { Suspense } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { CARD } from "@/components/home/home-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { liveEvents } from "@/lib/event-store";
import { listedEvents, type EventPhase } from "@/lib/events";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "이벤트" };

/* 이벤트 목록. 진행 중, 곧 열림, 끝남 순으로 카드(그림, 대상, 제목, 기간)를 쌓는다. 내용은 lib/event-store.ts */

export default function EventsPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">이벤트</h1>
        <p className="text-sm text-muted-foreground">제작자님과 이용자분께 드리는 혜택을 모았어요.</p>
      </div>
      <Suspense fallback={<EventsSkeleton />}>
        <EventList />
      </Suspense>
    </div>
  );
}

const PHASE_LABEL: Record<EventPhase, string> = { open: "진행 중", upcoming: "곧 열려요", ended: "끝남" };

async function EventList() {
  // 기간 판정은 요청 시각으로 한다.
  await connection();
  const items = listedEvents(new Date(), await liveEvents());
  if (items.length === 0) {
    return <p className="rounded-2xl bg-muted/50 p-6 text-center text-sm text-muted-foreground">지금 열린 이벤트가 없어요.</p>;
  }
  return (
    <ul className="flex flex-col gap-4">
      {items.map(({ event, phase }, index) => (
        <li key={event.slug}>
          <Link
            href={`/events/${event.slug}`}
            className={cn("group flex flex-col overflow-hidden rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring", CARD, phase === "ended" && "opacity-70")}
          >
            <Image
              src={event.image.src}
              alt={event.image.alt}
              width={event.image.width}
              height={event.image.height}
              loading={index < 2 ? "eager" : "lazy"}
              unoptimized={!event.image.src.startsWith("/images/events/")}
              className="aspect-[16/9] w-full object-cover"
            />
            <div className="flex flex-col gap-1.5 px-5 py-4">
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className={cn("rounded-full px-2 py-0.5 font-semibold", phase === "open" ? "bg-primary/10 text-primary" : "bg-muted")}>{PHASE_LABEL[phase]}</span>
                <span>{event.audience === "모두" ? "모두" : `${event.audience}님께`}</span>
              </p>
              <h2 className="text-base font-semibold group-hover:underline group-hover:underline-offset-4">{event.title}</h2>
              <p className="text-sm text-muted-foreground">{event.periodLabel}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function EventsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      {[0, 1].map((i) => (
        <Skeleton key={i} className="aspect-[16/9] w-full rounded-2xl" />
      ))}
    </div>
  );
}
