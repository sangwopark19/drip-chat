import { Suspense } from "react";
import type { Metadata } from "next";
import { AnalyticsTabs, deviceLabel, PERIOD_LABEL } from "@/components/admin/analytics/parts";
import { ReaderMargin } from "@/components/admin/analytics/reader-margin";
import { getSetting } from "@/lib/settings";
import { AdCost } from "@/components/admin/analytics/ad-cost";
import { num } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, Panel, StatCard, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pick } from "@/lib/queries/admin";
import { ANALYTICS_PERIODS, periodRange } from "@/lib/queries/analytics";
import { publicCampaignNames } from "@/lib/queries/scene-share";
import { readerFunnel, type Entry, type Cohort } from "@/lib/queries/reader-funnel";
import { requireAdmin } from "@/lib/session";
import { SOCIAL_PROVIDER_LABELS } from "@/lib/social-auth-shared";

export const metadata: Metadata = { title: "독자 전환" };
const path = "/admin/analytics/readers";
const splits = { source: "매체·소재", screen: "기기", day: "날짜" } as const;
const splitKeys = Object.keys(splits) as (keyof typeof splits)[];
const ratio = (a: number, b: number) => b ? `${num(a)} / ${num(b)}` : "관찰 전";
const perHundred = (a: number, b: number) => b ? `${(a * 100 / b).toFixed(2)}명` : "—";
const ms = (t: number | null) => t === null ? "—" : `${(t / 1000).toFixed(1)}초`;
const money = (won: number) => `${num(won)}원`;
const cost = (usd: number) => `$${usd.toFixed(4)}`;

export default function ReaderPage({ searchParams }: PageProps<typeof path>) {
  return (
    <>
      <AdminHeader title="독자 전환" description="처음 온 독자가 같은 대화방에서 다시 답변을 받고 직접 충전했는지 확인해요." />
      <AnalyticsTabs active={path} />
      <Suspense fallback={<AdminSkeleton rows={5} />}><Report searchParams={searchParams} /></Suspense>
    </>
  );
}

function Facts({ items }: { items: [string, number | string][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 border-b border-border/50 pb-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="shrink-0 font-medium tabular-nums">{typeof value === "number" ? num(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Breakdown({ entry: e, cohort: c, name }: { entry?: Entry; cohort?: Cohort; name?: string }) {
  return (
    <details className="rounded-xl border bg-card px-4 py-3">
      <summary className="cursor-pointer text-sm">
        <span className="font-semibold [overflow-wrap:anywhere]">{name ?? e?.label ?? c?.label}</span>
        {name && <span className="mt-1 block text-xs text-muted-foreground [overflow-wrap:anywhere]">{e?.label ?? c?.label}</span>}
        <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
          방문 {num(e?.browsers ?? 0)} · 가입 {num(c?.members ?? 0)} · 새 답변 {num(c?.answered ?? 0)} · 이관 후 새 답변 {num(c?.transferReply ?? 0)} · 첫 충전 {num(c?.buyers ?? 0)}
        </span>
      </summary>
      {e && <>
        <h3 className="mt-5 mb-3 text-xs font-semibold">방문 브라우저</h3>
        <Facts items={[
          ["첫 조작", e.interaction], ["첫 대사 전체 표시", e.opening], ["체험 입력창", e.input], ["추천 답장 표시", e.suggestions],
          ["입력창 표시까지", ms(e.inputMs)], ["첫 전송", e.send], ["추천 답장 사용", e.suggested],
          ["첫 답변 표시", e.reply], ["5회 표시", e.five], ["가입 안내", e.prompt],
          ["5회 후 가입 선택", e.promptSignup], ["5회 후 로그인 선택", e.promptLogin],
          ["외부 열기·주소 복사", e.switched], ["이어가기 번호 복사", e.codeCopied], ["외부 인증 화면", e.resumed], ["인증 화면 전체", e.signup],
          ["카카오 시작", e.kakao], ["Google 시작", e.google], ["Apple 시작", e.apple],
          ["간편 가입 동의 화면", e.consent], ["이관 요청", e.login], ["자동 복귀", e.automatic], ["다른 브라우저에서 자동 복귀", e.passed],
          ["번호 요청", e.challenge], ["번호 복귀", e.recovered], ["만료·이관 불가", e.expired + e.blocked],
        ]} />
      </>}
      {c && <>
        <h3 className="mt-5 mb-3 text-xs font-semibold">신규 계정</h3>
        <Facts items={[
          ["타인 작품 전송", c.sent], ["답변 성공", c.answered], ["같은 방 5회", c.five],
          ["체험 이관", c.transfer], ["이관 후 새 전송", c.transferSent], ["이관 후 새 답변", c.transferReply],
          ["방문 100개당 이관 후 새 답변", perHundred(c.linkedReply,e?.browsers ?? 0)],
          ["다음 날 재대화", ratio(c.returned,c.activeD1)], ["충전 제안", c.offered],
          ["상품 선택", c.selected], ["결제 동의", c.accepted], ["주문", c.ordered],
          ["7일 첫 충전", ratio(c.bought7,c.ready7)], ["30일 재충전", ratio(c.repeat30,c.ready30)], ["유료분 사용", c.used],
          ["첫 충전 순액", money(c.firstNet)], ["누적 충전 순액", money(c.net)], ["대화방 원가", cost(c.usd)],
          ["첫 충전 전 원가", cost(c.priorCost)], ["미충전자 원가", cost(c.unpaidCost)], ["정산 안분 추정", `${num(Math.round(c.makerStars))}플로린`],
        ]} />
        {c.dimension === "source" && <AdCost signups={c.members} chats={c.answered} payers={c.buyers} />}
      </>}
    </details>
  );
}

async function Report({ searchParams }: Pick<PageProps<typeof path>, "searchParams">) {
  await requireAdmin();
  const params = await searchParams;
  const period = pick(params.period, ANALYTICS_PERIODS, "7");
  const split = pick(params.by, splitKeys, "source");
  const { since, from, today } = periodRange(period);
  const [{ entries, cohorts, actions: a, sales: s, callbacks }, usdKrw] = await Promise.all([readerFunnel(since), getSetting("usdKrw")]);
  const e = entries.find(r => r.dimension === "total")!;
  const c = cohorts.find(r => r.dimension === "total")!;
  const visits = new Map(entries.filter(r => r.dimension === split).map(r => [r.label, r]));
  const joins = new Map(cohorts.filter(r => r.dimension === split).map(r => [r.label, r]));
  const labels = [...new Set([...joins.keys(), ...visits.keys()])];
  if (split === "day") labels.sort().reverse();
  const shareNames = split === "source" ? await publicCampaignNames(labels.slice(0, 100)) : null;
  return (
    <>
      <FilterChips items={ANALYTICS_PERIODS.map(p => ({
        label: PERIOD_LABEL[p], href: adminHref(path, { period: p, by: split }), active: period === p,
      }))} />
      <AdminSection title="신규 회원" description={`${from} ~ ${today} 한국 시간 · 이 기간에 가입한 계정의 현재까지 기록이에요.`}>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="가입" value={`${num(c.members)}명`} sub={`방문 연결 ${num(c.linked)}명 · 작품 보유 ${num(c.creators)}명`} />
          <StatCard label="이관 후 같은 방 새 답변" value={`${num(c.transferReply)}명`} sub={`방문 100개당 ${perHundred(c.linkedReply,e.browsers)}`} />
          <StatCard label="첫 실충전" value={`${num(c.buyers)}명`} sub={`첫 충전 순액 ${money(c.firstNet)}`} />
          <StatCard label="누적 실충전 순액" value={money(c.net)} sub={`유료분 사용 ${num(c.used)}명 · ${num(c.spend)}크라운`} />
        </div>
        <Panel>
          <Facts items={[
            ["24시간 내 체험 이관", c.transfer], ["5회 전 이관", c.early], ["이관한 방 새 전송", c.transferSent],
            ["타인 작품 새 전송", c.sent], ["타인 작품 답변 성공", c.answered], ["같은 방 5회", c.five],
            ["본인 작품 답변", c.own], ["요금 조회 뒤 답변", c.pricingReplies], ["장르 조회 뒤 답변", c.genreReplies],
          ]} />
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">대화는 가입 후 24시간 안의 기록이에요. 시간이 남은 회원도 현재까지의 수에 들어가요. 본인 작품은 별도로 세요. 첫 이관 방을 우선하고, 없으면 첫 답변 방을 기준으로 삼아요.</p>
        </Panel>
      </AdminSection>

      <AdminSection title="관찰을 마친 회원" description="각 칸의 분모는 해당 기간이 끝난 계정 수예요. 표본이 적으면 한 사람의 행동으로도 비율이 크게 바뀌어요.">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="24시간 내 답변" value={ratio(c.reply24,c.ready24)} sub={`같은 방 5회 ${num(c.five24)}명`} />
          <StatCard label="다음 날 같은 방 재대화" value={ratio(c.returned,c.activeD1)} sub={`가입 당일 활성 기준 · 전체 기준 ${ratio(c.returned,c.readyD1)}`} />
          <StatCard label="가입 후 7일 내 첫 충전" value={ratio(c.bought7,c.ready7)} sub={`관찰 중 ${num(c.members - c.ready7)}명`} />
          <StatCard label="첫 충전 후 30일 내 재충전" value={ratio(c.repeat30,c.ready30)} sub={`관찰 중 ${num(c.buyers - c.ready30)}명`} />
        </div>
      </AdminSection>

      <AdminSection title="유입과 전환 비교" description="가입 전 24시간 이내 인증이나 체험 이관으로 연결된 방문 중 마지막 태그 유입을 우선해요. 인증용 브라우저 전환보다 원래 유입을 우선해요. 뒤늦은 결제도 그 출처에 포함해요. 날짜별 방문은 도착일, 회원은 가입일로 나눠요.">
        <FilterChips items={splitKeys.map(key => ({ label: splits[key], href: adminHref(path, { period, by: key }), active: key === split }))} />
        {!labels.length && <EmptyState>이 기간에 집계할 방문 또는 가입이 없어요.</EmptyState>}
        {labels.slice(0, 100).map(label => <Breakdown key={label} name={shareNames?.get(label)} entry={visits.get(label)} cohort={joins.get(label)} />)}
        {labels.length > 100 && <p className="text-xs text-muted-foreground">가입이 많은 순으로 100개까지 표시해요.</p>}
      </AdminSection>

      <AdminSection title="체험과 인증" description="분석을 켠 방문 브라우저 수예요. 같은 브라우저의 반복 행동은 한 번만 세고 앱 전환 전후는 별개로 세요.">
        <Panel>
          <Facts items={[
            ["방문", e.browsers], ["첫 화면 조작", e.interaction], ["첫 대사 전체 표시", e.opening], ["체험 입력창 표시", e.input],
            ["추천 답장 표시", e.suggestions], ["입력창 표시까지", ms(e.inputMs)], ["체험 첫 전송", e.send], ["추천 문장 사용", e.suggested], ["체험 전송 실패", e.failed],
            ["첫 답변 표시", e.reply], ["5번째 답변 표시", e.five], ["5회 전 가입·로그인 선택", e.early],
            ["가입 안내 표시", e.prompt], ["5회 후 가입 선택", e.promptSignup], ["5회 후 로그인 선택", e.promptLogin], ["가입·로그인 화면", e.signup], ["간편 가입 완료", e.completed],
            ["외부 열기·주소 복사", e.switched], ["이어가기 번호 복사", e.codeCopied], ["외부 인증 화면", e.resumed], ["인증 후 이관 요청", e.login],
            ["자동 복귀", e.automatic], ["다른 브라우저에서 자동 복귀", e.passed], ["번호 요청", e.challenge], ["번호 복귀", e.recovered],
            ["만료·이미 다른 계정 이관", e.expired], ["번호 오류 등 복귀 실패", e.blocked],
            ["신규 가입 뒤 이관", e.fresh], ["기존 계정으로 이관", e.previous],
            ["요금 안내 조회", e.pricing], ["장르 조회", e.genres], ["공유 카드 선택", e.choices],
          ]} />
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            체험 이관은 서버 기록으로 {num(a.transferred)}명이고, 이 중 가입 24시간 이후 이관한 {num(a.returnedMembers)}명 중 {num(a.existingReply)}명이 같은 방에서 새 답변을 받았어요.
            장면 공유·복사 {num(e.shareCount)}회, 공유 링크로 들어와 가입한 뒤 타인 작품의 새 답변을 받은 회원은 {num(c.shareReplies)}명이에요.
          </p>
        </Panel>
      </AdminSection>

      <AdminSection title="인증 서버 복귀" description={`브라우저에서 인증을 시작한 수는 카카오 ${num(e.kakao)}, Google ${num(e.google)}, Apple ${num(e.apple)}예요. 아래는 서버 요청 횟수로, 내부 접속·재시도도 포함하며 회원과 연결하지 않아요.`}>
        {callbacks.length ? (
          <TableFrame>
            <Table>
              <TableHeader><TableRow>{["인증 수단", "기기", "서버 복귀", "세션 발급", "동의로 이동", "거절", "상태 오류", "기타"].map(v => <TableHead key={v}>{v}</TableHead>)}</TableRow></TableHeader>
              <TableBody>{callbacks.map(r => (
                <TableRow key={r.provider + r.device}>
                  <TableCell>{SOCIAL_PROVIDER_LABELS[r.provider]}</TableCell><TableCell>{deviceLabel(r.device)}</TableCell>
                  {[r.total,r.session,r.consent,r.denied,r.state,r.errors].map((n,i) => <TableCell key={i}>{num(n)}</TableCell>)}
                </TableRow>
              ))}</TableBody>
            </Table>
          </TableFrame>
        ) : <EmptyState>이 기간에 기록된 인증 서버 복귀가 없어요.</EmptyState>}
      </AdminSection>

      <AdminSection title="잔액 부족부터 대화방 복귀까지" description="선택한 기간에 타인 작품에서 행동한 전체 회원 수예요. 제안 표시와 상품 선택, 결제 동의는 실제 결제 환경만 포함해요.">
        <Panel>
          <Facts items={[
            ["낮은 잔액", a.low], ["기본 답변 0회", a.empty], ["부족으로 전송 차단", a.insufficient],
            ["충전 제안 표시", a.offer], ["상품 선택", a.product], ["1,000원 선택", a.minimum],
            ["제안 뒤 같은 방 상품 선택", a.afterOffer], ["제안 뒤 같은 방 주문", a.ordersAfterOffer], ["결제 동의", a.consent],
            ["쿠폰 받음", a.registered], ["출석 성공", a.attended], ["출석 후 같은 방 답변", a.afterAttendance],
            ["무료 방법 표시", a.freeShown], ["무료 답변으로 전환", a.freeSelected], ["전환 후 같은 방 답변", a.afterFree],
            ["방에 연결된 주문자", s.roomUsers], ["방에 연결된 충전자", s.roomBuyers], ["승인 후 복귀", a.success],
            ["취소 후 복귀", a.cancel], ["실패 후 복귀", a.failure], ["모의·시험 제안", a.testOffer],
            ["충전 후 10분 내 같은 방 답변", ratio(s.resumed,s.observed)], ["충전한 방 유료분 사용", s.used],
          ]} />
        </Panel>
      </AdminSection>

      <AdminSection title="결제 확인창을 닫은 자리" description="대화방과 상점의 단건 충전 확인창을 직접 닫은 회원 수예요. 한 회원이 여러 단계에서 닫을 수 있어요. 앱이나 탭을 바로 닫은 경우는 알 수 없어요.">
        <Panel>
          <Facts items={[
            ["확인창 닫음", a.closed], ["쿠폰을 고르기 전", a.closeCoupon], ["동의하기 전", a.closeConsent],
            ["동의한 뒤 결제 누르기 전", a.closeReady], ["주문을 만들지 못한 뒤", a.closeError],
          ]} />
        </Panel>
      </AdminSection>

      <AdminSection title="충전 쿠폰과 상품 선택" description="대화방은 타인 작품, 상점은 단건 충전 화면에서 기록된 회원 수예요. 모의·시험 결제 환경을 제외하고 화면별로 한 번씩 세요. 이벤트 페이지와 리워드 탭에서 자동으로 받은 쿠폰은 여기에 들어가지 않고, 받은 것과 결제에 쓴 것은 별개예요.">
        <Panel>
          <Facts items={[
            ["대화방 쿠폰 표시", a.roomCouponVisible], ["대화방 인증 선택", a.roomVerify], ["대화방 받기 시도", a.roomAttempt],
            ["대화방 받기 오류", a.roomCouponError], ["대화방에서 받음", a.registered], ["대화방 상품 선택", a.product],
            ["상점 쿠폰 표시", a.storeCouponVisible], ["상점 인증 선택", a.storeVerify], ["상점 받기 시도", a.storeAttempt],
            ["상점 받기 오류", a.storeCouponError], ["상점에서 받음", a.storeRegistered], ["상점 상품 선택", a.storeProduct],
            ["상점 결제 동의", a.storeConsent], ["상점 첫 상품 표시", a.storeVisible],
            ["방에서 결제창 준비", a.roomReady], ["상점에서 결제창 준비", a.storeReady],
          ]} />
        </Panel>
      </AdminSection>

      <AdminSection title="대화방에서 연 상점" description="위 상점 집계 중 원래 방을 연결한 회원의 단계별 인원이에요. 결제창 준비는 주문과 결제창 주소를 받은 시점이에요. 승인 여부는 결제 내역으로 확인하세요.">
        <Panel>
          <Facts items={[
            ["방 연결 성공", a.linked], ["첫 상품 표시", a.linkedVisible], ["상품 선택", a.linkedProduct],
            ["결제 동의", a.linkedConsent], ["결제창 준비", a.linkedReady], ["상점에서 방 복귀 선택", a.linkedBack],
          ]} />
        </Panel>
      </AdminSection>

      <AdminSection title="충전을 미룬 이유" description="대화방에서 ‘나중에’를 누른 뒤 또는 상점에서 자발적으로 선택한 항목이에요. 항목별로 중복 회원을 한 번만 세며, 응답하지 않은 회원의 이유는 알 수 없어요.">
        <Panel>
          <Facts items={[
            ["방에서 나중에 선택", a.later], ["방 · 가격 부담", a.price], ["방 · 결제 수단", a.method],
            ["방 · 혜택 이해", a.couponUnclear], ["방 · 무료 이용 선호", a.freeOnly], ["방 · 잠시 쉬기", a.pause],
            ["상점 · 가격 부담", a.storePrice], ["상점 · 결제 수단", a.storeMethod], ["상점 · 혜택 이해", a.storeCouponUnclear],
            ["상점 · 무료 이용 선호", a.storeFree], ["상점 · 잠시 쉬기", a.storePause],
          ]} />
        </Panel>
      </AdminSection>

      <AdminSection title="단건 충전과 원가" description="모든 회원의 주문 생성일 기준이에요. 실제 결제사의 직접 충전만 세고, 환불 뒤 양의 금액이 남은 승인만 성공으로 봐요.">
        <Panel>
          <Facts items={[
            ["주문자", s.ordered], ["실충전자", s.buyers], ["승인 유지 / 주문 건수", ratio(s.paid,s.orders)],
            ["대화방 승인 유지 / 주문", ratio(s.roomPaid,s.roomOrders)], ["대기 건수", s.pending], ["실패 건수", s.failed],
            ["취소 건수", s.canceled], ["환불액", money(s.refunds)], ["충전 순액", money(s.net)],
            ["모의·시험 등 제외 건수", s.tests], ["신규 회원 쿠폰 충전자", c.coupon], ["쿠폰과 초대 보상 동시 적용 계정", c.invited],
            ["신규 회원 대화방 원가", cost(c.usd)], ["쿠폰 충전자 원가", cost(c.couponCost)], ["나머지 신규 회원 원가", cost(c.usd - c.couponCost)],
            ["비회원 대화 호출", s.guestCalls], ["비회원 대화 원가", cost(s.guestCost)], ["단가 미확인 호출", c.unpriced + s.guestUnknown],
            ["체험 첫 답변 표시", ms(e.guestMs)], ["회원 첫 본문 표시", ms(a.firstText)], ["회원 답변 완료 표시", ms(a.finished)],
          ]} />
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">원가는 기록된 공급사 비용의 합계예요. 제작자 정산이나 매체비는 포함하지 않아요. 회원 원가는 신규 가입자의 타인 작품 대화방 호출 기준이고, 체험은 회원과 연결하지 않아 내부 시험을 포함할 수 있어요. 시간은 화면에 보인 응답의 중앙값으로 회원 답변 완료 표시가 {num(a.displayed)}건이에요.</p>
        </Panel>
      </AdminSection>

      <AdminSection title="신규 회원의 비용 차감 계산" description="신규 회원의 타인 작품 대화에서 발생한 비용과 직접 충전을 비교해요.">
        <Panel>
          <Facts items={[
            ["첫 대화 호출 평균", c.firstCalls ? cost(c.firstCost / c.firstCalls) : "—"],
            ["첫 충전 전 원가", cost(c.priorCost)], ["미충전자 원가", cost(c.unpaidCost)],
            ["차감 없는 호출 원가", cost(c.freeCost)], ["제작자 대화 보상 추정", `${num(Math.round(c.makerStars))}플로린`],
            ["팬 유입 보상", `${num(c.fanStars)}플로린`],
          ]} />
          <p className="my-3 text-xs leading-relaxed text-muted-foreground">제작자 대화 보상은 일별 작품 정산액을 유료 사용분 비율로 나눈 추정치예요. 팬 유입 보상은 해당 충전 주문의 회수분을 반영했어요. 실제 현금 지급액과는 차이가 있어요. 첫 충전 전 원가는 충전자만 포함하며 차감 없는 호출과 겹칠 수 있어요.</p>
          <ReaderMargin key={period} net={c.net} usd={c.usd} usdKrw={usdKrw} makerStars={c.makerStars} fanStars={c.fanStars}
            unpriced={c.unpriced} unsettled={c.unsettled} />
        </Panel>
      </AdminSection>

      <section className="space-y-2 text-xs leading-relaxed text-muted-foreground">
        <h2 className="text-sm font-semibold text-foreground">해석할 때</h2>
        <p>새 전송·답변은 계측을 시작한 뒤 서버에 저장한 메시지만 세요. 이관·분기로 복사한 기록, 이어쓰기, 재생성, 중단·환불 답변은 제외해요. 삭제된 기록은 이후 집계에서 빠질 수 있어요.</p>
        <p>첫 화면 조작은 화면이 보인 상태에서 첫 터치·클릭·키보드·휠 입력을 뜻해요. 분석 차단, 앱 종료, 브라우저 전환으로 기록이 빠질 수 있어요. 유입을 연결하지 못했다고 자연 유입으로 보지는 않아요.</p>
        <p>방문 100개당 인원은 같은 기간 안에 유입과 가입이 모두 연결된 회원만 포함해요. 날짜별로는 첫 방문과 가입 날짜가 다를 수 있어요. 다음 날은 한국 날짜, 10분은 기간 중 첫 대화방 충전 시각부터 계산해요.</p>
      </section>
    </>
  );
}
