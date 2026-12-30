import { Suspense } from "react";
import { AcquisitionSummary } from "@/components/admin/analytics/acquisition";
import { AdDetails } from "@/components/admin/analytics/ad-details";
import { AnalyticsTabs, PERIOD_LABEL } from "@/components/admin/analytics/parts";
import { AdminHeader, AdminSkeleton, adminHref, FilterChips } from "@/components/admin/ui";
import { syncStates } from "@/lib/ads/spend-store";
import { kstDay, shiftDay } from "@/lib/points";
import { adAcquisition } from "@/lib/queries/ad-acquisition";
import { pick } from "@/lib/queries/admin";
import { ANALYTICS_PERIODS } from "@/lib/queries/analytics";
import { requireAdmin } from "@/lib/session";

const path = "/admin/analytics/ads";

const views = [
  { key: "tracked", label: "광고 연결 가입", href: path },
  { key: "members", label: "전체 가입", href: path + "/members" },
] as const;
type ReportProps = Pick<PageProps<typeof path>, "searchParams"> & { view: typeof views[number]["key"] };

export function AdReport({ searchParams, view }: ReportProps) {
  return (
    <>
      <div className="flex flex-col gap-3">
        <AdminHeader title="광고비·가입" />
        <AnalyticsTabs active={path} />
      </div>
      <Suspense fallback={<AdminSkeleton rows={3} />}>
        <Report view={view} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Report({ searchParams, view }: ReportProps) {
  await requireAdmin();
  const periods = ["all", ...ANALYTICS_PERIODS] as const;
  const period = pick((await searchParams).period, periods, "all");
  const today = kstDay();
  const start = period === "all" ? null : shiftDay(today, 1 - Number(period));
  const allMembers = view === "members";
  const current = allMembers ? views[1] : views[0];
  return (
    <>
      <div className="grid min-w-0 gap-3">
        <FilterChips label="가입 집계 기준" variant="views" items={views.map(v => ({
          label: v.label, href: adminHref(v.href, { period }), active: view === v.key,
        }))} />
        <FilterChips label="조회 기간" variant="period" items={periods.map(p => ({
          label: p === "all" ? (allMembers ? "누적 전체" : "집행 시작부터") : PERIOD_LABEL[p],
          href: adminHref(current.href, { period: p }), active: period === p,
        }))} />
      </div>
      <Suspense key={view + period + today} fallback={<AdminSkeleton />}>
        <Summary start={start} today={today} allMembers={allMembers} />
      </Suspense>
    </>
  );
}

async function Summary({ start, today, allMembers }: { start: string | null; today: string; allMembers: boolean }) {
  const [{ report, costs, detailFrom, editorDays, members }, states] = await Promise.all([
    adAcquisition(start, today, allMembers), syncStates(),
  ]);
  const { from } = report;
  return (
    <>
      <p className="-mt-3 text-xs text-muted-foreground">
        {members?.since && !start && <>가입 {members.since.replaceAll("-", ".")}부터 · 광고비 </>}{from.replaceAll("-", ".")} – {today.replaceAll("-", ".")} · 한국 시간
      </p>
      <AcquisitionSummary report={report} members={members} states={states} />
      <div className="grid min-w-0 gap-2">
        {detailFrom < from && <p className="text-xs text-muted-foreground">상세 분석은 {detailFrom.replaceAll("-", ".")}부터 모든 유료 소셜 광고를 포함해요.</p>}
        <AdDetails key={detailFrom} from={detailFrom} days={editorDays} states={states}
          costs={costs.map(({ creative, day, amount, fixed, reportedAmount }) => ({ creative, day, amount, fixed, reportedAmount }))} />
      </div>
    </>
  );
}
