import Link from "next/link";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { Skeleton } from "@/components/ui/skeleton";
import { adminPendingCounts } from "@/lib/queries/admin";
import { pendingCoverCount } from "@/lib/queries/public-covers";
import { requireAdmin } from "@/lib/session";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7 lg:flex-row lg:gap-8">
      <Suspense fallback={<NavFallback />}>
        <AdminNavGate />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col gap-6">{children}</div>
    </div>
  );
}

/** 관리자에게만 메뉴를 보여 준다. 각 페이지도 requireAdmin()으로 다시 막는다. */
async function AdminNavGate() {
  const admin = await requireAdmin();
  const [counts, covers] = await Promise.all([adminPendingCounts(), admin.adultContentVisible ? pendingCoverCount() : 0]);
  return (
    <>
    {process.env.MOBILE_CONFIG && <Link className="font-semibold text-primary" href="/admin/mobile">앱 운영</Link>}
    <AdminNav
      counts={{
        reports: counts.reportTargets,
        feedback: counts.feedback,
        reviews: counts.reviews,
        payouts: counts.payouts,
        tagRequests: counts.tagRequests,
        // 주문 메뉴: 결제사 결과를 기다리는 환불 + 회원이 앱에서 낸 환불 신청
        refunds: counts.refunds + counts.refundRequests,
        covers,
      }}
    />
    </>
  );
}

function NavFallback() {
  return (
    <>
      <Skeleton className="h-8 w-full rounded-full lg:hidden" />
      <Skeleton className="hidden h-[480px] w-44 shrink-0 rounded-2xl lg:block" />
    </>
  );
}
