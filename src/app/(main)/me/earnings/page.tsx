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
import { DONATION_STAR_RATE, DONATION_STAR_RATE_HIGH, FOUNDING_NAME, PAYOUT_DAYS, POINT_NAME, STAR_EXCHANGE_POINT_DAYS, STAR_NAME, STAR_WON } from "@/lib/config";
import { gradeInfo } from "@/lib/creator";
import { nextPayoutDay, payoutMinimum } from "@/lib/payouts";
import { getEarningsSummary, listCharacterEarnings, listMonthlyStatements, listPayoutRequests, listStarHistory } from "@/lib/queries/creator";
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
  const [summary, characters, history, payouts, statements] = await Promise.all([
    getEarningsSummary(me.id),
    listCharacterEarnings(me.id),
    listStarHistory(me.id),
    listPayoutRequests(me.id),
    listMonthlyStatements(me.id),
  ]);
  const minimum = payoutMinimum(summary.founding === "active");
  const payDays = PAYOUT_DAYS.map((d) => `${d}일`).join("·");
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
                현금 1{STAR_NAME} = {STAR_WON}원 · {POINT_NAME} 교환 1:1 · {grade.id === "none" ? "크리에이터 등급 없음" : `${grade.label} 등급 · 배분율 ${Math.round(grade.rate * 1000) / 10}%`}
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
            <span>
              · 다른 사용자가 내 캐릭터와 대화하며 쓴 충전 {POINT_NAME}에 배분율(등급 + 단독 공개·신작·{FOUNDING_NAME} 가산)을 곱해 {STAR_NAME}으로
              적립해요. 보너스·개발용 {POINT_NAME}으로 한 대화와 내가 만든 캐릭터와 나눈 대화는 빠져요.
            </span>
            <span>· 매일 오전 9시(한국 시간)에 전날 대화분을 정산해요.</span>
            <span>
              · 후원은 후원액의 {Math.round(DONATION_STAR_RATE * 100)}%(베스트 등급 이상 {Math.round(DONATION_STAR_RATE_HIGH * 100)}%)가 바로 적립돼요.
            </span>
            <span>
              · 내 초대 코드로 가입한 친구가 결제하면 첫 결제부터 6개월 동안 결제액의 5%를 팬 유입 {STAR_NAME}으로 드려요.
            </span>
          </span>
        }
      >
        <Link href="/me/donations" className="text-sm font-medium text-primary">
          받은 후원 내역 보기
        </Link>
      </Section>

      <Section title="정산 명세" description={`월별로 대화 수익의 기준이 된 충전 ${POINT_NAME}, 정산에서 뺀 보너스 ${POINT_NAME}, 평균 배분율과 다른 수익을 보여 줘요.`}>
        <StatementTable items={statements} />
      </Section>

      <Section title="캐릭터별 적립" description="대화 수익이 정산된 캐릭터예요.">
        <CharacterEarnings items={characters} />
      </Section>

      <Section
        title="플로린샵"
        description={`${STAR_NAME}을 보너스 ${POINT_NAME}으로 1:1 바꿔 대화에 쓸 수 있어요. 바꾼 ${POINT_NAME}은 ${STAR_EXCHANGE_POINT_DAYS}일 안에 써야 해요.`}
      >
        <ExchangeShop stars={summary.stars} />
      </Section>

      <Section
        title="정산 신청"
        description={`${minimum.toLocaleString()}${STAR_NAME}부터 현금 정산을 신청할 수 있어요${summary.founding === "active" ? `(${FOUNDING_NAME}는 최소 정산액이 없어요)` : ""}. 매월 ${payDays}에 그 전날까지 신청한 몫을 사업소득 원천징수(3.3%)를 빼고 지급해요. 신청하면 ${STAR_NAME}이 바로 차감되고, 반려되면 운영자가 돌려드려요.`}
      >
        <div className="flex flex-col gap-5">
          <PayoutForm
            stars={summary.stars}
            eligible={summary.grade !== "none"}
            hasPending={hasPending}
            minimum={minimum}
            payDay={nextPayoutDay()}
          />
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

type Statement = Awaited<ReturnType<typeof listMonthlyStatements>>[number];

/** 월별 정산 명세 (정책안 v2.8 3.2 '정산마다 기준 유료 크라운·제외분·요율 명세') */
function StatementTable({ items }: { items: Statement[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">아직 정산된 수익이 없어요.</p>;
  const n = (v: number) => v.toLocaleString();
  return (
    <div className="overflow-x-auto rounded-2xl border">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left font-medium">월</th>
            <th className="px-3 py-2 text-right font-medium">기준 충전 {POINT_NAME}</th>
            <th className="px-3 py-2 text-right font-medium">제외(보너스)</th>
            <th className="px-3 py-2 text-right font-medium">평균 배분율</th>
            <th className="px-3 py-2 text-right font-medium">대화 수익</th>
            <th className="px-3 py-2 text-right font-medium">후원·팬 유입·운영</th>
          </tr>
        </thead>
        <tbody className="divide-y tabular-nums">
          {items.map((m) => (
            <tr key={m.month}>
              <td className="px-3 py-2">{m.month}</td>
              <td className="px-3 py-2 text-right">{n(m.paidSpent)}</td>
              <td className="px-3 py-2 text-right text-muted-foreground">{n(m.bonusSpent)}</td>
              <td className="px-3 py-2 text-right">{m.rate ? `${(Math.round(m.rate * 1000) / 10).toFixed(1)}%` : "-"}</td>
              <td className="px-3 py-2 text-right font-medium">{n(m.chatStars)}</td>
              <td className="px-3 py-2 text-right">
                {n(m.donationStars)} · {n(m.fanStars)} · {n(m.adminStars)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
