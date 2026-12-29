import { Suspense } from "react";
import type { Metadata } from "next";
import { CopyReport } from "@/components/admin/analytics/copy-report";
import { AnalyticsTabs } from "@/components/admin/analytics/parts";
import { AnalyticsSummary } from "@/components/admin/analytics/summary";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, adminHref, AdminSkeleton, FilterChips } from "@/components/admin/ui";
import { syncStates } from "@/lib/ads/spend-store";
import { SUMMARY_LABEL, SUMMARY_PERIODS, type SummaryPeriod } from "@/lib/analytics/summary";
import { dotted, summaryText } from "@/lib/analytics/summary-text";
import { pick } from "@/lib/queries/admin";
import { analyticsSummary } from "@/lib/queries/analytics-summary";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "방문 분석" };
const path = "/admin/analytics";

export default function AdminAnalyticsPage({ searchParams }: PageProps<typeof path>) {
  return (
    <>
      <div className="flex flex-col gap-3">
        <AdminHeader title="방문 분석" />
        <AnalyticsTabs active={path} />
      </div>
      <Suspense fallback={<AdminSkeleton rows={3} />}><Report searchParams={searchParams} /></Suspense>
    </>
  );
}

async function Report({ searchParams }: Pick<PageProps<typeof path>, "searchParams">) {
  await requireAdmin();
  const period = pick((await searchParams).period, SUMMARY_PERIODS, "7");
  return (
    <>
      <FilterChips label="조회 기간" variant="period" items={SUMMARY_PERIODS.map(p => ({
        label: SUMMARY_LABEL[p], href: adminHref(path, { period: p === "7" ? null : p }), active: p === period,
      }))} />
      <Suspense key={period} fallback={<AdminSkeleton rows={3} />}><Results period={period} /></Suspense>
    </>
  );
}

async function Results({ period }: { period: SummaryPeriod }) {
  const [d, states] = await Promise.all([analyticsSummary(period), syncStates()]);
  const now = new Date();
  return (
    <>
      <div className="-mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground tabular-nums">
          {d.from === d.end ? dotted(d.end) : `${dotted(d.from)} – ${dotted(d.end)}`} · {formatDateTime(now).slice(5)} 조회
        </p>
        <CopyReport text={summaryText(d, now)} />
      </div>
      <AnalyticsSummary d={d} states={states} />
    </>
  );
}
