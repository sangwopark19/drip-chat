import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Info, Star } from "lucide-react";
import { CharacterEarnings } from "@/components/earnings/character-earnings";
import { ExchangeShop } from "@/components/earnings/exchange-shop";
import { PayoutAnchor, PayoutForm } from "@/components/earnings/payout-form";
import { PayoutHistory, StarHistory } from "@/components/earnings/star-history";
import { CARD } from "@/components/home/home-sections";
import { Section } from "@/components/me/section";
import { CreatorVerification } from "@/components/settings/creator-verification";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DONATION_STAR_RATE, DONATION_STAR_RATE_HIGH, FOUNDING_NAME, PAYOUT_DAYS, PAYOUT_MIN_STARS, POINT_NAME, STAR_EXCHANGE_POINT_DAYS, STAR_NAME, STAR_WON } from "@/lib/config";
import { gradeInfo } from "@/lib/creator";
import { homeSerif } from "@/lib/fonts";
import { nextPayoutDay } from "@/lib/payouts";
import { getEarningsSummary, listCharacterEarnings, listMonthlyStatements, listPayoutRequests, listStarHistory } from "@/lib/queries/creator";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "제작자 수익" };

/*
 * 제작자 수익. 휴대폰은 지갑 → 내용 한 줄, 1024px 이상은 왼쪽에 내용, 오른쪽에 지갑(보유 플로린·적립·정산 신청)을 따라오게 고정한다.
 * 상점(store/page.tsx)과 같은 배치·흰 카드 결이고, 플로린 숫자와 섹션 제목은 명조(font-serif, homeSerif.variable)로 세운다.
 * 왼쪽 칸은 1024~1280px에서 좁아지므로 칸 안 부품은 화면 폭이 아니라 카드 폭(@container)으로 나눈다.
 */
export default function EarningsPage({ searchParams }: PageProps<"/me/earnings">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8 lg:gap-6")}>
      <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">제작자 수익</h1>
      <Suspense fallback={<EarningsSkeleton />}>
        <EarningsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const GRID = "grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8";
/** 지갑: 휴대폰은 맨 위, 넓은 화면은 오른쪽 칸에 머리 아래로 따라온다 */
const ASIDE = "lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:col-start-2 lg:row-start-1";
const MAIN = "flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-1";

async function EarningsContent({ searchParams }: Pick<PageProps<"/me/earnings">, "searchParams">) {
  const me = await requireUser("/me/earnings");
  const [summary, characters, history, payouts, statements] = await Promise.all([
    getEarningsSummary(me.id),
    listCharacterEarnings(me.id),
    listStarHistory(me.id),
    listPayoutRequests(me.id),
    listMonthlyStatements(me.id),
  ]);
  const minimum = PAYOUT_MIN_STARS;
  const payDays = PAYOUT_DAYS.map((d) => `${d}일`).join("·");
  const grade = gradeInfo(summary.grade);
  const hasPending = payouts.some((p) => p.status === "requested");
  const stats = [
    { label: "어제 적립", value: summary.yesterday },
    { label: "이번 달 적립", value: summary.month },
    { label: "총 누적", value: summary.total },
  ];

  return (
    <div className={GRID}>
      <div className={ASIDE}>
        <section aria-label={`보유 ${STAR_NAME}`} className={cn("flex flex-col gap-4 rounded-2xl p-5 lg:p-6", CARD)}>
          <div className="flex flex-col gap-1">
            <p className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
              <Star aria-hidden className="size-4 fill-amber-400 text-amber-400" />
              보유 {STAR_NAME}
            </p>
            <p className="font-serif text-[34px] font-bold leading-tight tracking-tight tabular-nums lg:text-[40px]">
              {summary.stars.toLocaleString()}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              현금 1{STAR_NAME} = {STAR_WON}원 · 보너스 {POINT_NAME} 교환 1:1 · {grade.id === "none" ? "제작자 등급 없음" : `${grade.label} 등급 · 배분율 ${Math.round(grade.rate * 1000) / 10}%`}
            </p>
          </div>
          <dl className="grid grid-cols-3 divide-x divide-border/60 border-y border-border/60 py-3">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse items-center gap-0.5 px-1">
                <dt className="text-[11px] text-muted-foreground">{s.label}</dt>
                <dd className="font-serif text-base font-bold tabular-nums">{s.value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-2">
            <p className="text-[13px] leading-relaxed">
              {!me.identityVerified ? "현금 정산은 본인인증이 필요해요."
                : summary.grade === "none" ? "루키 등급부터 현금 정산을 신청할 수 있어요."
                : hasPending ? "처리 중인 정산 신청이 있어요."
                : summary.stars < minimum ? `현금 정산까지 ${(minimum - summary.stars).toLocaleString()}${STAR_NAME} 남았어요.`
                : `정산 신청 가능액 ${summary.stars.toLocaleString()}${STAR_NAME}`}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button asChild variant="outline" className="h-11 px-2 text-[13px]">
                <a href="#exchange">{POINT_NAME} 교환</a>
              </Button>
              <Button asChild className="h-11 px-2 text-[13px]">
                <a href="#payout">현금 정산</a>
              </Button>
            </div>
          </div>
          <div className="-mt-1 flex items-center justify-center gap-4 text-xs text-muted-foreground">
            <Link href="/creator-club" className="flex items-center hover:text-foreground">
              제작자 클럽 <ChevronRight aria-hidden className="size-3.5" />
            </Link>
            <a href="#settlement-policy" className="flex items-center hover:text-foreground">
              정산 기준 <ChevronRight aria-hidden className="size-3.5" />
            </a>
          </div>
        </section>
      </div>

      <div className={MAIN}>
        <Section title="정산 명세" description={`월별로 대화 수익의 기준이 된 충전 ${POINT_NAME}, 정산에서 뺀 보너스 ${POINT_NAME}, 평균 배분율과 다른 수익을 보여 줘요.`}>
          <StatementTable items={statements} />
        </Section>

        <Section title="캐릭터별 적립" description="대화 수익이 정산된 캐릭터예요.">
          <CharacterEarnings items={characters} />
        </Section>

        <Section
          id="exchange"
          title="플로린샵"
          description={`${STAR_NAME}을 보너스 ${POINT_NAME}으로 1:1 바꿔 대화에 쓸 수 있어요. 바꾼 ${POINT_NAME}은 ${STAR_EXCHANGE_POINT_DAYS}일 안에 써야 해요.`}
        >
          <ExchangeShop stars={summary.stars} />
        </Section>

        <Section
          id="payout"
          title="정산 신청"
          action={me.identityVerified && <span className="shrink-0 text-xs font-semibold text-primary">본인인증 완료</span>}
          description={`${minimum.toLocaleString()}${STAR_NAME}부터 현금 정산을 신청할 수 있어요. 매월 ${payDays}에 그 전날까지 신청한 몫을 사업소득 원천징수(3.3%)를 빼고 지급해요. 신청하면 ${STAR_NAME}이 바로 차감되고, 반려되면 운영자가 돌려드려요.`}
        >
          <PayoutAnchor />
          <div className="flex flex-col gap-5">
            {me.identityVerified ? (
              <PayoutForm
                stars={summary.stars}
                eligible={summary.grade !== "none"}
                hasPending={hasPending}
                minimum={minimum}
                payDay={nextPayoutDay()}
              />
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-semibold">
                  {hasPending ? "신청한 정산금을 받으려면 본인인증이 필요해요." : "현금 정산을 신청하려면 본인인증이 필요해요."}
                </p>
                <CreatorVerification returnTo="/me/earnings#payout" result={(await searchParams).verify} />
              </div>
            )}
            <div className="flex flex-col gap-2 border-t border-border/60 pt-4">
              <p className="text-sm font-semibold">신청 내역</p>
              <PayoutHistory items={payouts} />
            </div>
            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              지급 전 계좌 명의 확인과 세금 신고에 필요한 정보를 운영팀이 등록한 이메일로 따로 요청해요.
            </p>
          </div>
        </Section>

        <Section title={`${STAR_NAME} 내역`} action={<span className="shrink-0 pt-1 text-xs text-muted-foreground">최근 50건</span>}>
          <StarHistory items={history} />
        </Section>

        {/* 정산 기준은 접지 않고 문장 그대로 둔다 (정산이 어떻게 계산되는지 늘 보이게). 지갑의 '정산 기준'에서 바로 온다 */}
        <Section
          id="settlement-policy"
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
          <Link href="/me/donations" className="flex w-fit items-center text-sm font-medium text-primary">
            받은 후원 내역 보기 <ChevronRight aria-hidden className="size-4" />
          </Link>
        </Section>
      </div>
    </div>
  );
}

type Statement = Awaited<ReturnType<typeof listMonthlyStatements>>[number];

/**
 * 월별 정산 명세 (정책안 v2.8 3.2 '정산마다 기준 유료 크라운·제외분·요율 명세').
 * 카드 폭이 넉넉하면 표로, 좁으면(휴대폰·1024~1280px 왼쪽 칸) 달마다 같은 항목을 세로로 적은 카드로 보여 준다.
 */
function StatementTable({ items }: { items: Statement[] }) {
  if (!items.length) return <p className="rounded-2xl bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground">아직 정산된 수익이 없어요.</p>;
  const n = (v: number) => v.toLocaleString();
  const rate = (m: Statement) => (m.rate ? `${(Math.round(m.rate * 1000) / 10).toFixed(1)}%` : "-");
  const columns = [
    { label: `기준 충전 ${POINT_NAME}`, value: (m: Statement) => n(m.paidSpent) },
    { label: "제외(보너스)", value: (m: Statement) => n(m.bonusSpent), muted: true },
    { label: "평균 배분율", value: rate },
    { label: "대화 수익", value: (m: Statement) => n(m.chatStars), strong: true },
    { label: "후원·팬 유입·운영", value: (m: Statement) => `${n(m.donationStars)} · ${n(m.fanStars)} · ${n(m.adminStars)}` },
  ];
  return (
    <div className="@container">
      <table className="hidden w-full text-[13px] @[33rem]:table">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b border-border/60">
            <th className="py-2 pr-2 text-left font-medium">월</th>
            {columns.map((c) => (
              <th key={c.label} className="px-2 py-2 text-right font-medium last:pr-0">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60 tabular-nums">
          {items.map((m) => (
            <tr key={m.month}>
              <td className="py-2.5 pr-2 font-serif font-bold">{m.month}</td>
              {columns.map((c) => (
                <td key={c.label} className={cn("px-2 py-2.5 text-right last:pr-0", c.muted && "text-muted-foreground", c.strong && "font-semibold")}>
                  {c.value(m)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col gap-3 @[33rem]:hidden">
        {items.map((m) => (
          <li key={m.month} className="rounded-2xl bg-muted/40 px-4 py-3.5">
            <p className="mb-2 font-serif text-[15px] font-bold tabular-nums">{m.month}</p>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[13px] tabular-nums">
              {columns.map((c) => (
                <div key={c.label} className="contents">
                  <dt className="text-muted-foreground">{c.label}</dt>
                  <dd className={cn("text-right", c.muted && "text-muted-foreground", c.strong && "font-semibold")}>{c.value(m)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EarningsSkeleton() {
  return (
    <div className={GRID}>
      <div className={ASIDE}>
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
      <div className={MAIN}>
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    </div>
  );
}
