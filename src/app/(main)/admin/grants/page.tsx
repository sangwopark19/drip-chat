import { Suspense } from "react";
import type { Metadata } from "next";
import { BulkGrantForm } from "@/components/admin/bulk-grant-form";
import { BetaCreatorRecipientsForm } from "@/components/admin/beta-creator-recipients-form";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, EmptyState } from "@/components/admin/ui";
import { POINT_NAME } from "@/lib/config";
import { realPaymentsOpen } from "@/lib/payments";
import { adminBulkGrants } from "@/lib/queries/admin";
import { eventRewardReport } from "@/lib/event-rewards";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "일괄 지급" };

export default function AdminGrantsPage() {
  return (
    <>
      <AdminHeader
        title="일괄 지급"
        description={`여러 사용자에게 같은 ${POINT_NAME}을 한 번에 지급해요. 클로즈베타 제작자의 개발용 ${POINT_NAME}·테스터 체험 ${POINT_NAME}에 써요.`}
      />
      <AdminSection title="클로즈베타 제작자 자동 지급" description="선정 이메일을 인증하면 개발용 크라운 30,000개를 한 번 지급해요. 만료일은 없어요.">
        <BetaCreatorRecipientsForm />
      </AdminSection>
      <AdminSection title="일회성 수동 지급">
        <BulkGrantForm paidGrantOpen={realPaymentsOpen()} />
      </AdminSection>
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <EventRewards />
      </Suspense>
      <Suspense fallback={<AdminSkeleton rows={2} />}>
        <RecentGrants />
      </Suspense>
    </>
  );
}

async function RecentGrants() {
  await requireAdmin();
  const rows = await adminBulkGrants();
  return (
    <AdminSection title="최근 일괄 지급">
      {rows.length === 0 ? (
        <EmptyState>아직 일괄 지급한 기록이 없어요.</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y rounded-2xl border border-border/70 bg-card text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3">
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDateTime(r.createdAt)}</span>
              <span className="min-w-0 flex-1 break-words">{r.note}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.adminName ?? "알 수 없음"}</span>
            </li>
          ))}
        </ul>
      )}
    </AdminSection>
  );
}

/** 이벤트 페이지에서 계정당 한 번 받는 혜택 (lib/events.ts). 승인 단계 없이 누르면 바로 지급되고, 여기서는 명단만 본다 */
async function EventRewards() {
  await requireAdmin();
  const reports = await eventRewardReport();
  if (reports.length === 0) return null;
  return (
    <>
      {reports.map((r) => (
        <AdminSection
          key={r.reward.id}
          title={`이벤트 혜택 · ${r.reward.label}`}
          description={`${r.event.title} 페이지에서 받은 계정 ${r.total.toLocaleString()} / ${r.reward.cap.toLocaleString()}. ${r.reward.amount.toLocaleString()}${POINT_NAME}씩, ${formatDateTime(r.reward.closesAt)}까지 받을 수 있어요.`}
        >
          <p className="text-sm text-muted-foreground">{r.byChoice.map((c) => `${c.label} ${c.count}`).join(" · ")}</p>
          {r.recent.length === 0 ? (
            <EmptyState>아직 받은 계정이 없어요.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y rounded-2xl border border-border/70 bg-card text-sm">
              {r.recent.map((c) => (
                <li key={c.userId} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatDateTime(c.at)}</span>
                  <span className="min-w-0 flex-1 break-words">{c.name ?? "탈퇴한 계정"}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{c.choice ?? "고른 항목 없음"}</span>
                </li>
              ))}
            </ul>
          )}
        </AdminSection>
      ))}
    </>
  );
}
