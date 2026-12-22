import { Suspense } from "react";
import type { Metadata } from "next";
import { AnalyticsTabs } from "@/components/admin/analytics/parts";
import { num } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, Panel, Pill, StatCard, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { weeklyFunnel, type PayMethodRow } from "@/lib/queries/weekly-funnel";
import { requireAdmin } from "@/lib/session";
import { biggestStop, EMPTY_CELL, isMeasured, passage, rate, STEPS, type Phase, type Step, type Week } from "@/lib/weekly-steps";

export const metadata: Metadata = { title: "주간 사람 수" };
const path = "/admin/analytics/weekly";
const WEEKS = 8;
const PHASES: { key: Phase; title: string; unit: string }[] = [
  { key: "before", title: "가입 전", unit: "방문 브라우저 수" },
  { key: "after", title: "가입 뒤", unit: "회원 수" },
];
const METHODS: Record<string, string> = {
  kakaopay: "카카오페이", naverpay: "네이버페이", tosspay: "토스페이", payco: "페이코", card: "신용·체크카드",
};
const COUPONS = [["use", "쿠폰 사용"], ["keep", "다음에 쓰기"], ["none", "쓸 쿠폰 없음"]] as const;

const shortDay = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`;
const span = (week: Week) => `${shortDay(week.start)}~${shortDay(week.end)}`;
const people = (n: number) => `${num(n)}명`;
const share = (part: number, base: number) => {
  const percent = rate(part, base);
  return percent === null ? "" : ` (${percent}%)`;
};

export default function WeeklyPage({ searchParams }: PageProps<typeof path>) {
  return (
    <>
      <AdminHeader title="주간 사람 수" description="방문부터 결제 승인까지 단계마다 몇 명이 남았는지 한 주씩 봐요." />
      <AnalyticsTabs active={path} />
      <Suspense fallback={<AdminSkeleton rows={5} />}><Report searchParams={searchParams} /></Suspense>
    </>
  );
}

function StopCard({ week, phase, title }: { week: Week; phase: Phase; title: string }) {
  const stop = biggestStop(week, phase);
  if (!stop) return <StatCard label={title} value="아직 없음" sub="이 주에는 멈춘 사람을 셀 기록이 없어요." />;
  return (
    <StatCard label={title} value={`${stop.from.label} → ${stop.to.label}`}
      sub={`${people(stop.base)} 중 ${people(stop.stopped)}이 여기서 멈췄어요${share(stop.stopped, stop.base)}`} />
  );
}

function StepRow({ step, week, max, worst }: { step: Step; week: Week; max: number; worst: boolean }) {
  const measured = isMeasured(step, week);
  const { people: count } = week.cells[step.key] ?? EMPTY_CELL;
  const previous = STEPS[STEPS.indexOf(step) - 1];
  const from = previous && passage(previous, week);
  return (
    <li className="flex flex-col gap-1.5 border-b border-border/50 pb-3 last:border-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-semibold">{step.label}</span>
          {worst && <Pill tone="warn">앞에서 가장 많이 멈춤</Pill>}
        </span>
        <span className="shrink-0 text-base font-bold tabular-nums">{measured ? people(count) : "측정 전"}</span>
      </div>
      {measured && (
        <div className="h-2 overflow-hidden rounded-r-[4px] bg-muted" aria-hidden>
          <div className="h-full rounded-r-[4px] bg-primary/85" style={{ width: `${max ? (count / max) * 100 : 0}%`, minWidth: count ? 2 : 0 }} />
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">
        {step.hint}
        {from && from.base > 0 && (
          <span className="block text-foreground/80">
            {previous.label} {people(from.base)} 중 {people(from.moved)}이 이어졌어요{share(from.moved, from.base)}
            {from.skipped > 0 && ` · 이 단계를 건너뛰고 더 간 ${people(from.skipped)}`}
          </span>
        )}
      </p>
    </li>
  );
}

function Trend({ weeks }: { weeks: Week[] }) {
  const sticky = "sticky left-0 z-10 bg-card";
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className={sticky}>단계</TableHead>
            {weeks.map(week => <TableHead key={week.start} className="text-right">{week.current ? "이번 주" : span(week)}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {STEPS.map((step, i) => (
            <TableRow key={step.key}>
              <TableCell className={`${sticky} font-medium`}>{step.label}</TableCell>
              {weeks.map(week => {
                const from = i ? passage(STEPS[i - 1], week) : null;
                return (
                  <TableCell key={week.start} className="text-right tabular-nums">
                    {isMeasured(step, week) ? num(week.cells[step.key]?.people ?? 0) : <span className="text-muted-foreground">측정 전</span>}
                    {from && from.base > 0 && <span className="block text-[11px] text-muted-foreground">{num(from.moved)}/{num(from.base)}</span>}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

function PayMethods({ items }: { items: PayMethodRow[] }) {
  if (!items.length) return <EmptyState>이 주에 결제수단별로 남은 기록이 없어요.</EmptyState>;
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>{["결제수단", "결제창", "승인", "취소", "실패"].map((label, i) => <TableHead key={label} className={i ? "text-right" : undefined}>{label}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {items.map(r => (
            <TableRow key={r.method}>
              <TableCell className="font-medium">{METHODS[r.method] ?? r.method}</TableCell>
              {[r.opened, r.paid, r.canceled, r.failed].map((n, i) => <TableCell key={i} className="text-right tabular-nums">{num(n)}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

async function Report({ searchParams }: Pick<PageProps<typeof path>, "searchParams">) {
  await requireAdmin();
  const { week: wanted } = await searchParams;
  const { weeks, methods, coupons, makers } = await weeklyFunnel(WEEKS);
  const week = weeks.find(w => w.start === wanted) ?? weeks[0];
  const choices = coupons.filter(r => r.week === week.start);
  const hidden = makers.get(week.start) ?? 0;
  return (
    <>
      <FilterChips items={weeks.map(w => ({
        label: w.current ? `이번 주 ${span(w)}` : span(w), href: adminHref(path, { week: w.current ? "" : w.start }), active: w === week,
      }))} />

      <AdminSection title="가장 많이 멈춘 곳" description={week.settled
        ? "다음 단계로 가지 않은 사람이 가장 많은 곳이에요."
        : "아직 7일을 다 지켜보지 않은 사람이 있어 이어진 수가 더 늘 수 있어요."}>
        <div className="grid gap-3 sm:grid-cols-2">
          {PHASES.map(({ key, title }) => <StopCard key={key} week={week} phase={key} title={title} />)}
        </div>
      </AdminSection>

      <AdminSection title="단계별 사람 수" description={`${span(week)} 한국 시간 · 같은 사람은 단계마다 한 번만 세요.`}>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {PHASES.map(({ key, title, unit }) => {
            const steps = STEPS.filter(step => step.phase === key);
            const max = Math.max(0, ...steps.map(step => week.cells[step.key]?.people ?? 0));
            const worst = PHASES.map(p => biggestStop(week, p.key)?.to.key);
            return (
              <Panel key={key}>
                <h3 className="mb-4 flex items-baseline justify-between gap-2 text-sm font-semibold">
                  {title}<span className="text-xs font-normal text-muted-foreground">{unit}</span>
                </h3>
                <ol className="flex flex-col gap-3">
                  {steps.map(step => <StepRow key={step.key} step={step} week={week} max={max} worst={worst.includes(step.key)} />)}
                </ol>
              </Panel>
            );
          })}
        </div>
        {hidden > 0 && <p className="text-xs text-muted-foreground">이 주에 가입한 제작자 {people(hidden)}은 뺐어요.</p>}
      </AdminSection>

      <AdminSection title="주별 비교" description="큰 숫자는 그 주의 사람 수, 작은 숫자는 앞 단계에서 이어진 수예요.">
        <Trend weeks={weeks} />
      </AdminSection>

      <AdminSection title="결제수단과 쿠폰" description="결제창을 연 회원과 결제 화면에서 돌아온 회원만 세요. 승인 인원은 위의 단계별 사람 수를 기준으로 보세요.">
        <PayMethods items={methods.filter(r => r.week === week.start)} />
        {choices.length > 0 && (
          <Panel>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {COUPONS.map(([key, label]) => (
                <div key={key} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium tabular-nums">{people(choices.find(r => r.choice === key)?.people ?? 0)}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        )}
      </AdminSection>

      <section className="space-y-2 text-xs leading-relaxed text-muted-foreground">
        <h2 className="text-sm font-semibold text-foreground">해석할 때</h2>
        <p>관리자, 내부·심사 계정, 제작자, 시험 결제, 자동 수집기는 뺐어요. 작품이 있거나 제작자로 선정된 계정을 제작자로 봐요. 나중에 작품을 만들면 지난 주 기록에서도 빠져요.</p>
        <p>이어진 사람은 그 주에 앞 단계를 거친 사람 중 7일 안에 다음 단계로 간 사람이에요. 전부터 있던 회원도 단계별 사람 수에 들어가서 두 수는 다를 수 있어요. 앞 단계가 30명보다 적으면 비율을 적지 않아요.</p>
        <p>가입 전은 브라우저, 가입 뒤는 회원 수예요. 체험은 모든 작품을 합쳐 세요. 광고하지 않는 작품을 체험하고 다른 브라우저에서 가입하면 두 기록을 이을 수 없어, 체험에서 가입으로 간 사람이 실제보다 적게 보여요. 방문 분석을 끈 사람의 방문·전송·잔액 부족·상품 선택은 남지 않아요.</p>
        <p>측정 전은 0명이 아니라 그때는 기록하지 않았다는 뜻이에요. 기록을 시작한 첫 주는 시작하기 전에 온 사람도 앞 단계에 들어 있어, 이어진 수가 실제보다 적게 보여요. 결제창과 승인은 이용권도 포함하지만, 상품 선택은 충전 상품만 남아요.</p>
      </section>
    </>
  );
}
