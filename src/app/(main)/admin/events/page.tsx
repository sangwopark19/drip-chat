import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { EVENT_PHASE } from "@/components/admin/event-phase";
import { formatDay, num } from "@/components/admin/format";
import { Plus } from "lucide-react";
import { AdminHeader, AdminSkeleton, Pill } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { eventAdminData } from "@/lib/event-admin";
import { storedEvents } from "@/lib/event-store";
import { eventPhase } from "@/lib/events";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "이벤트" };

export default function AdminEventsPage() {
  return (
    <>
      <AdminHeader
        title="이벤트"
        description="이벤트를 만들고 고치며, 혜택 받은 사람과 공모전 응모작을 보고 명단을 내려받아요. 회수나 정지는 이름을 눌러 사용자 화면에서 해요."
        action={
          <Button asChild className="h-9 rounded-xl px-3.5">
            <Link href="/admin/events/new">
              <Plus /> 새 이벤트
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <EventCards />
      </Suspense>
    </>
  );
}

async function EventCards() {
  await requireAdmin();
  await connection();
  const now = new Date();
  const rows = await Promise.all((await storedEvents()).map(async (s) => ({ ...s, data: await eventAdminData(s.event) })));
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map(({ event, data, hidden }) => {
        const phase = event.unpublished ? { label: "공개 보류", tone: "default" as const } : EVENT_PHASE[eventPhase(event, now)];
        const s = data.summary;
        return (
          <li key={event.slug}>
            <Link
              href={`/admin/events/${event.slug}`}
              className="flex h-full gap-4 rounded-2xl border border-border/70 bg-card p-4 transition-colors hover:border-primary/40"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={event.image.src} alt="" className="aspect-video w-28 shrink-0 rounded-lg object-cover" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {hidden ? <Pill tone="warn">내림</Pill> : <Pill tone={phase.tone}>{phase.label}</Pill>}
                  <Pill>{event.audience}</Pill>
                </div>
                <p className="truncate font-semibold">{event.title}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatDay(event.startsAt)} ~ {formatDay(event.endsAt)}
                </p>
                <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {s.cap !== null && (
                    <div className="flex gap-1">
                      <dt className="text-muted-foreground">받은 계정</dt>
                      <dd className="font-medium tabular-nums">
                        {num(s.claimed)} / {num(s.cap)}
                      </dd>
                    </div>
                  )}
                  {event.contest && (
                    <div className="flex gap-1">
                      <dt className="text-muted-foreground">응모작</dt>
                      <dd className="font-medium tabular-nums">{num(s.entries)}</dd>
                    </div>
                  )}
                  {s.needsCheck > 0 && (
                    <div className="flex gap-1 text-amber-400">
                      <dt>확인 필요</dt>
                      <dd className="font-medium tabular-nums">{num(s.needsCheck)}</dd>
                    </div>
                  )}
                  {s.cap === null && !event.contest && <span className="text-muted-foreground">혜택과 공모전이 없는 안내 이벤트예요</span>}
                </dl>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
