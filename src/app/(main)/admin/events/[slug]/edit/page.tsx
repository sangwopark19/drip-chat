import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ChevronLeft, Copy, History, RotateCcw } from "lucide-react";
import { ActionButton } from "@/components/admin/action-button";
import { EventEditor } from "@/components/admin/event-editor";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, EmptyState } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { restoreEventAction } from "@/lib/actions/admin-events";
import { rewardClaimCount } from "@/lib/event-rewards";
import { eventToJson } from "@/lib/event-schema";
import { eventRevisions, storedEvent } from "@/lib/event-store";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "이벤트 고치기" };

export default function EditEventPage(props: PageProps<"/admin/events/[slug]/edit">) {
  return (
    <Suspense fallback={<AdminSkeleton rows={4} />}>
      <EditEvent params={props.params} />
    </Suspense>
  );
}

async function EditEvent({ params }: { params: PageProps<"/admin/events/[slug]/edit">["params"] }) {
  await requireAdmin();
  await connection();
  const { slug } = await params;
  const stored = await storedEvent(slug);
  if (!stored) notFound();
  const { event } = stored;
  const [claimed, revisions] = await Promise.all([event.reward ? rewardClaimCount(event.reward) : 0, eventRevisions(slug)]);
  return (
    <>
      <Link href={`/admin/events/${slug}`} className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> {event.title}
      </Link>
      <AdminHeader
        title="이벤트 고치기"
        description={
          stored.source === "code"
            ? "아직 코드에 적힌 처음 내용이에요. 저장하면 이때부터 관리 화면 내용이 쓰여요."
            : `${stored.updatedBy ?? "관리자"}님이 ${formatDateTime(stored.updatedAt)}에 마지막으로 고쳤어요. 저장하면 바로 반영돼요.`
        }
        action={!event.unpublished && (
          <Button asChild variant="outline" size="sm" className="h-9 rounded-xl">
            <Link href={`/admin/events/new?from=${slug}`}>
              <Copy /> 복사해서 새로 만들기
            </Link>
          </Button>
        )}
      />
      <EventEditor key={stored.updatedAt?.getTime() ?? "code"} initial={eventToJson(event)} create={false} claimed={claimed} />
      <AdminSection
        title={
          <span className="flex items-center gap-1.5">
            <History className="size-4" /> 저장한 판
          </span>
        }
        description="되돌리면 그 판을 지금 규칙으로 다시 검사해 저장해요. 받은 분이 있는 혜택의 잠금도 그대로예요."
      >
        {revisions.length === 0 ? (
          <EmptyState>아직 관리 화면에서 저장한 적이 없어요.</EmptyState>
        ) : (
          <ul className="flex flex-col divide-y divide-border/60 rounded-2xl border border-border/70">
            {revisions.map((r, i) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="w-36 shrink-0 text-muted-foreground tabular-nums">{formatDateTime(r.createdAt)}</span>
                <span className="w-20 shrink-0 truncate">{r.editor ?? "관리자"}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.note || "메모 없음"}</span>
                {i === 0 ? (
                  <span className="text-xs text-primary">지금 판</span>
                ) : (
                  <ActionButton
                    action={restoreEventAction.bind(null, slug, r.id)}
                    confirm={{ title: "이 판으로 되돌릴까요?", description: "지금 내용은 판 기록에 남아 있어 다시 되돌릴 수 있어요.", confirmLabel: "되돌리기" }}
                    success="되돌렸어요"
                    size="sm"
                    variant="outline"
                  >
                    <RotateCcw /> 되돌리기
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </AdminSection>
    </>
  );
}
