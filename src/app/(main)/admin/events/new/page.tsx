import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ChevronLeft } from "lucide-react";
import { EventEditor } from "@/components/admin/event-editor";
import { AdminHeader, AdminSkeleton } from "@/components/admin/ui";
import { blankEvent, eventToJson } from "@/lib/event-schema";
import { storedEvent } from "@/lib/event-store";
import { param } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "새 이벤트" };

/** 새 이벤트. ?from=주소 로 들어오면 그 이벤트를 복사해 시작한다(혜택 id와 이름은 비운다) */
export default function NewEventPage(props: PageProps<"/admin/events/new">) {
  return (
    <>
      <Link href="/admin/events" className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> 이벤트
      </Link>
      <AdminHeader title="새 이벤트" description="저장하면 '목록에 보이는 때'부터 이벤트 목록과 페이지에 나타나요. 등록 규칙에 걸리면 저장되지 않아요." />
      <Suspense fallback={<AdminSkeleton rows={4} />}>
        <NewEventForm searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function NewEventForm({ searchParams }: { searchParams: PageProps<"/admin/events/new">["searchParams"] }) {
  await requireAdmin();
  await connection();
  const from = param((await searchParams).from);
  const source = from ? await storedEvent(from) : null;
  const initial = source && !source.event.unpublished ? eventToJson(source.event) : blankEvent();
  if (source && !source.event.unpublished) {
    initial.slug = "";
    initial.title = `${initial.title} (복사)`;
    if (initial.contest) initial.contest.tag = "";
    if (initial.reward) {
      initial.reward.id = "";
      initial.reward.label = "";
      initial.reward.notify.href = "/events";
    }
  }
  return <EventEditor initial={initial} create claimed={0} />;
}
