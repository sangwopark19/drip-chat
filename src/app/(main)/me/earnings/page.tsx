import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Info, Star } from "lucide-react";
import { CharacterEarnings } from "@/components/earnings/character-earnings";
import { ExchangeShop } from "@/components/earnings/exchange-shop";
import { PayoutForm } from "@/components/earnings/payout-form";
import { PayoutHistory, StarHistory } from "@/components/earnings/star-history";
import { Section } from "@/components/me/section";
import { Skeleton } from "@/components/ui/skeleton";
import { DONATION_STAR_RATE, PAYOUT_MIN_STARS, POINT_NAME, STAR_NAME, STAR_WON } from "@/lib/config";
import { gradeInfo } from "@/lib/creator";
import { getEarningsSummary, listCharacterEarnings, listPayoutRequests, listStarHistory } from "@/lib/queries/creator";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "크리에이터 수익" };

export default function EarningsPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-xl font-bold">크리에이터 수익</h1>
      <Suspense fallback={<EarningsSkeleton />}>
        <EarningsContent />
      </Suspense>
    </div>
  );
}

async function EarningsContent() {
  const me = await requireUser("/me/earnings");
  const [summary, characters, history, payouts] = await Promise.all([
    getEarningsSummary(me.id),
    listCharacterEarnings(me.id),
    listStarHistory(me.id),
    listPayoutRequests(me.id),
  ]);
  const grade = gradeInfo(summary.grade);
  const hasPending = payouts.some((p) => p.status === "requested");
  const stats = [
    { label: "어제 적립", value: summary.yesterday },
    { label: "이번 달 적립", value: summary.month },
    { label: "총 누적", value: summary.total },
  ];

  return (
    <>
      <section className="bg-brand relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-primary/15 sm:p-8">
        <div aria-hidden className="absolute -right-10 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-white/80">보유 {STAR_NAME}</p>
              <p className="flex items-center gap-2 text-4xl font-extrabold tracking-tight tabular-nums sm:text-5xl">
                <Star className="size-8 fill-white sm:size-10" />
                {summary.stars.toLocaleString()}
              </p>
              <p className="text-xs text-white/80">
                1{STAR_NAME} = {STAR_WON}원 · {grade.id === "none" ? "크리에이터 등급 없음" : `${grade.label} 등급 · 적립률 ${Math.round(grade.rate * 1000) / 10}%`}
              </p>
            </div>
            <Link href="/creator-club" className="rounded-full bg-white/15 px-4 py-2 text-sm font-medium hover:bg-white/25">
              크리에이터 클럽
            </Link>
          </div>
          <dl className="grid grid-cols-3 divide-x divide-white/20 rounded-2xl bg-black/15 py-3">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse items-center gap-0.5 px-1">
                <dt className="text-[11px] text-white/75 sm:text-xs">{s.label}</dt>
                <dd className="text-base font-bold tabular-nums sm:text-lg">{s.value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <Section
        title="정산 기준"
        description={
          <span className="flex flex-col gap-1">
            <span>· 다른 사용자가 내 캐릭터와 대화하며 쓴 충전 {POINT_NAME}에 등급별 적립률을 곱해 {STAR_NAME}로 적립해요.</span>
            <span>· 매일 오전 9시(한국 시간)에 전날 대화분을 정산해요. 내가 만든 캐릭터와 나눈 대화는 제외돼요.</span>
            <span>· 후원은 수수료 {Math.round((1 - DONATION_STAR_RATE) * 100)}%를 뺀 금액이 바로 적립돼요.</span>
          </span>
        }
      >
        <Link href="/me/donations" className="text-sm font-medium text-primary">
          받은 후원 내역 보기
        </Link>
      </Section>

      <Section title="캐릭터별 적립" description="대화 수익이 정산된 캐릭터예요.">
        <CharacterEarnings items={characters} />
      </Section>

      <Section title="스타샵" description={`${STAR_NAME}를 만료 없는 보너스 ${POINT_NAME}으로 바꿔 대화에 쓸 수 있어요. 큰 상품일수록 더 많이 받아요.`}>
        <ExchangeShop stars={summary.stars} />
      </Section>

      <Section
        title="정산 신청"
        description={`${PAYOUT_MIN_STARS.toLocaleString()}${STAR_NAME}부터 현금 정산을 신청할 수 있어요. 신청하면 ${STAR_NAME}가 바로 차감되고, 반려되면 운영자가 돌려드려요.`}
      >
        <div className="flex flex-col gap-5">
          <PayoutForm stars={summary.stars} eligible={summary.grade !== "none"} hasPending={hasPending} />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">신청 내역</p>
            <PayoutHistory items={payouts} />
          </div>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            지급 전 본인 확인과 세금 신고에 필요한 정보를 운영팀이 등록한 이메일로 따로 요청해요.
          </p>
        </div>
      </Section>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{STAR_NAME} 내역</h2>
          <span className="text-xs text-muted-foreground">최근 50건</span>
        </div>
        <StarHistory items={history} />
      </section>
    </>
  );
}

function EarningsSkeleton() {
  return (
    <>
      <Skeleton className="h-52 w-full rounded-3xl" />
      <Skeleton className="h-32 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </>
  );
}
