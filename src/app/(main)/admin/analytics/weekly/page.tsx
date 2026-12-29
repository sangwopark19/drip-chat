import { Suspense } from "react";
import type { Metadata } from "next";
import { AnalyticsTabs } from "@/components/admin/analytics/parts";
import { AdminHeader, AdminSkeleton } from "@/components/admin/ui";
import { WeeklyReport } from "@/components/admin/analytics/weekly-report";
import { weeklyFunnel } from "@/lib/queries/weekly-funnel";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "주간 사람 수" };
const path = "/admin/analytics/weekly";

export default function WeeklyPage() {
  return (
    <>
      <AdminHeader title="주간 사람 수" description="방문부터 결제 승인까지 단계마다 몇 명이 남았는지 한 주씩 봐요." />
      <AnalyticsTabs active={path} />
      <Suspense fallback={<AdminSkeleton rows={5} />}><Report /></Suspense>
    </>
  );
}

async function Report() {
  await requireAdmin();
  return <WeeklyReport {...await weeklyFunnel(8)} />;
}
