import { Suspense } from "react";
import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { DripMark } from "@/components/brand/logo";
import { ChargeProducts } from "@/components/points/charge-products";
import { CheckinButton } from "@/components/points/checkin-button";
import { ModelCostTable } from "@/components/points/model-cost-table";
import { PointHistory } from "@/components/points/point-history";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { checkIns, pointTransactions } from "@/db/schema";
import { listEnabledModels } from "@/lib/ai/models";
import { CHECKIN_REWARD, POINT_NAME } from "@/lib/config";
import { kstDay } from "@/lib/points";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: `${POINT_NAME} 충전` };

export default function PointsPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-xl font-bold">{POINT_NAME} 충전</h1>
      <Suspense fallback={<PointsSkeleton />}>
        <PointsContent />
      </Suspense>
    </div>
  );
}

async function PointsContent() {
  const me = await requireUser("/points");
  const [todayCheckIn, models, history] = await Promise.all([
    db
      .select({ day: checkIns.day })
      .from(checkIns)
      .where(and(eq(checkIns.userId, me.id), eq(checkIns.day, kstDay())))
      .limit(1),
    listEnabledModels(),
    db
      .select({
        id: pointTransactions.id,
        type: pointTransactions.type,
        description: pointTransactions.description,
        amount: pointTransactions.amount,
        balanceAfter: pointTransactions.balanceAfter,
        createdAt: pointTransactions.createdAt,
      })
      .from(pointTransactions)
      .where(eq(pointTransactions.userId, me.id))
      .orderBy(desc(pointTransactions.createdAt))
      .limit(50),
  ]);

  return (
    <>
      <section className="bg-brand relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-primary/15 sm:p-8">
        <div aria-hidden className="absolute -right-10 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
        <div aria-hidden className="absolute -bottom-24 right-24 size-56 rounded-full bg-black/10 blur-2xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-white/80">보유 {POINT_NAME}</p>
            <p className="flex items-center gap-2 text-4xl font-extrabold tracking-tight tabular-nums sm:text-5xl">
              <DripMark className="size-9 drop-shadow sm:size-11 [&_path:first-child]:fill-white [&_path:last-child]:stroke-primary" />
              {me.points.toLocaleString()}
            </p>
            <p className="text-xs text-white/75">
              매일 출석하면 {CHECKIN_REWARD}
              {POINT_NAME}을 드려요. (한국 시간 자정 기준)
            </p>
          </div>
          <CheckinButton done={todayCheckIn.length > 0} />
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">충전 상품</h2>
        <ChargeProducts />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">모델별 차감 안내</h2>
          <p className="text-sm text-muted-foreground">
            캐릭터의 답변 1회마다 선택한 모델에 따라 {POINT_NAME}이 차감돼요. 답변 생성에 실패하면 자동으로 돌려드려요.
          </p>
        </div>
        <ModelCostTable models={models} />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">이용 내역</h2>
          <span className="text-xs text-muted-foreground">최근 50건</span>
        </div>
        <PointHistory items={history} />
      </section>
    </>
  );
}

function PointsSkeleton() {
  return (
    <>
      <Skeleton className="h-44 w-full rounded-3xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-36 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-2xl" />
    </>
  );
}
