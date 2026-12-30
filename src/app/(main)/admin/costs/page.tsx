import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { formatDateTime, num } from "@/components/admin/format";
import { SyncPricesButton } from "@/components/admin/sync-prices-button";
import { AdminHeader, AdminSection, AdminSkeleton, adminHref, EmptyState, FilterChips, Pill, StatCard, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { USAGE_KIND_LABEL, type UsageKind } from "@/lib/ai/usage";
import { POINT_NAME } from "@/lib/config";
import { adminAiCosts, COST_PERIODS, pick, type CostPeriod, type UsageSums } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "AI 원가" };

const PERIOD_LABEL: Record<CostPeriod, string> = { "1": "오늘", "7": "최근 7일", "30": "최근 30일", all: "전체 기간" };

export default function AdminCostsPage(props: PageProps<"/admin/costs">) {
  return (
    <>
      <AdminHeader
        title="AI 원가"
        description={`Venice 호출마다 남긴 원가와 차감한 ${POINT_NAME}을 비교해요. 텍스트는 Venice가 응답에 적은 청구액을, 이미지·음성·임베딩은 동기화한 단가로 계산해요.`}
        action={<SyncPricesButton />}
      />
      <Suspense fallback={<AdminSkeleton rows={3} />}>
        <Costs searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/** 원 단위 반올림 (-0원으로 보이지 않게 0으로 맞춘다) */
const won = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`;

function usd(n: number) {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: n >= 1 ? 2 : 4 })}`;
}

function compact(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return num(Math.round(n));
}

const kindLabel = (kind: string) => USAGE_KIND_LABEL[kind as UsageKind] ?? kind;

async function Costs({ searchParams }: { searchParams: PageProps<"/admin/costs">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const period = pick(sp.period, COST_PERIODS, "7");
  const [data, usdKrw, dripRevenue] = await Promise.all([adminAiCosts({ period }), getSetting("usdKrw"), getSetting("dripRevenueRatio")]);
  const { totals, tests, byKind, byModel, daily, prices } = data;

  /** 원가(원)·실수령(원)·마진 */
  const econ = (s: UsageSums) => {
    const cost = s.usd * usdKrw;
    const revenue = s.charged * dripRevenue;
    const margin = revenue - cost;
    return { cost, revenue, margin, rate: revenue > 0 ? margin / revenue : null, perCall: s.calls ? cost / s.calls : 0 };
  };
  const total = econ(totals);

  return (
    <>
      <FilterChips
        items={COST_PERIODS.map((p) => ({
          label: PERIOD_LABEL[p],
          href: adminHref("/admin/costs", { period: p === "7" ? "" : p }),
          active: p === period,
        }))}
      />

      {(prices.count === 0 || totals.unpriced > 0) && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <div className="flex flex-col gap-0.5">
            <p className="font-semibold">
              {prices.count === 0 ? "아직 Venice 단가를 받지 않았어요." : `단가가 없어 원가를 계산하지 못한 호출이 ${num(totals.unpriced)}건 있어요.`}
            </p>
            <p className="text-amber-100/75">
              이 호출들은 원가 합계에서 빠져 있어요. &apos;Venice 단가 동기화&apos;를 누르면 단가를 받고 비어 있던 원가를 채워요.
            </p>
          </div>
        </div>
      )}

      <AdminSection title={PERIOD_LABEL[period]}>
        {tests.calls > 0 && <p className="mb-3 rounded-lg bg-muted px-4 py-3 text-sm">
          전체 원가 중 관리자 테스트 {won(tests.usd * usdKrw)} · 작품 {num(tests.works)}개 · AI 호출 {num(tests.calls)}회
          {tests.unpriced > 0 && ` · 단가 미확인 ${num(tests.unpriced)}건 제외`}
        </p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <StatCard label="원가" value={won(total.cost)} sub={`${usd(totals.usd)} · 호출 ${num(totals.calls)}회`} />
          <StatCard label={`차감 ${POINT_NAME}`} value={num(totals.charged)} sub={`유료 ${num(totals.paid)}`} />
          <StatCard label="실수령 추정" value={won(total.revenue)} sub={`1${POINT_NAME} = ${dripRevenue}원`} />
          <StatCard
            label="마진"
            value={<span className={total.margin < 0 ? "text-rose-400" : undefined}>{won(total.margin)}</span>}
            sub={total.rate === null ? "차감 없음" : `마진율 ${Math.round(total.rate * 100)}%`}
            tone={total.margin < 0 ? "warn" : "default"}
          />
          <StatCard
            label="실패 호출"
            value={num(totals.failed)}
            sub={`실패 원가 ${won(totals.failedUsd * usdKrw)}`}
            tone={totals.failed ? "warn" : "default"}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          환율 {num(usdKrw)}원/USD, 1{POINT_NAME} 실수령 {dripRevenue}원으로 계산해요.{" "}
          <Link href="/admin/settings" className="text-primary hover:underline">
            설정에서 바꾸기
          </Link>
          {prices.syncedAt && <> · 단가 {num(prices.count)}개, 마지막 동기화 {formatDateTime(prices.syncedAt)}</>}
        </p>
      </AdminSection>

      <AdminSection title="용도별" description={`기억 요약·임베딩·추천처럼 ${POINT_NAME}을 받지 않는 호출은 다른 용도의 마진에서 메워야 해요.`}>
        {byKind.length === 0 ? (
          <EmptyState>이 기간에 기록된 호출이 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">용도</TableHead>
                  <TableHead className="text-right">호출</TableHead>
                  <TableHead className="text-right">원가</TableHead>
                  <TableHead className="text-right">호출당 원가</TableHead>
                  <TableHead className="text-right">차감 {POINT_NAME}</TableHead>
                  <TableHead className="text-right">실수령</TableHead>
                  <TableHead className="pr-4 text-right">마진</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {byKind.map((k) => {
                  const e = econ(k);
                  return (
                    <TableRow key={k.kind}>
                      <TableCell className="px-4 font-medium">{kindLabel(k.kind)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {num(k.calls)}
                        {k.failed > 0 && <span className="ml-1 text-xs text-rose-400">실패 {num(k.failed)}</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{won(e.cost)}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{won(e.perCall)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(k.charged)}</TableCell>
                      <TableCell className="text-right tabular-nums">{won(e.revenue)}</TableCell>
                      <TableCell className="pr-4 text-right">
                        <Margin margin={e.margin} rate={e.rate} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      <AdminSection title="모델별" description="원가가 큰 순서예요. 호출당 원가와 호출당 차감을 비교하면 가격을 조정할 모델을 고를 수 있어요.">
        {byModel.length === 0 ? (
          <EmptyState>이 기간에 기록된 호출이 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[1060px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">모델</TableHead>
                  <TableHead className="text-right">호출</TableHead>
                  <TableHead>사용량</TableHead>
                  <TableHead className="text-right">원가</TableHead>
                  <TableHead className="text-right">호출당 원가</TableHead>
                  <TableHead className="text-right">호출당 차감</TableHead>
                  <TableHead className="text-right">차감 {POINT_NAME}</TableHead>
                  <TableHead className="pr-4 text-right">마진</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {byModel.map((m) => {
                  const e = econ(m);
                  return (
                    <TableRow key={m.modelId} className="align-top">
                      <TableCell className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <span className="font-medium">{m.name}</span>
                          {m.name !== m.modelId && <code className="text-[11px] text-muted-foreground">{m.modelId}</code>}
                          <div className="flex flex-wrap gap-1">
                            {m.kinds.map((k) => (
                              <Pill key={k}>{kindLabel(k)}</Pill>
                            ))}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums">
                        {num(m.calls)}
                        {m.failed > 0 && <span className="block text-xs text-rose-400">실패 {num(m.failed)}</span>}
                      </TableCell>
                      <TableCell className="py-3 text-xs text-muted-foreground">
                        <UsageAmount sums={m} kinds={m.kinds} />
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums">
                        {won(e.cost)}
                        <span className="block text-xs text-muted-foreground">{usd(m.usd)}</span>
                        {m.unpriced > 0 && <span className="block text-xs text-amber-400">단가 없음 {num(m.unpriced)}건</span>}
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums">{won(e.perCall)}</TableCell>
                      <TableCell className="py-3 text-right tabular-nums">
                        {m.calls ? `${(m.charged / m.calls).toLocaleString("ko-KR", { maximumFractionDigits: 1 })}` : "-"}
                        <span className="block text-xs text-muted-foreground">실수령 {won(m.calls ? (m.charged * dripRevenue) / m.calls : 0)}</span>
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums">{num(m.charged)}</TableCell>
                      <TableCell className="py-3 pr-4 text-right">
                        <Margin margin={e.margin} rate={e.rate} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>

      <AdminSection title="일별" description="한국 시간 기준, 최근 31일까지 보여 줘요.">
        {daily.length === 0 ? (
          <EmptyState>이 기간에 기록된 호출이 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[620px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">날짜</TableHead>
                  <TableHead className="text-right">호출</TableHead>
                  <TableHead className="text-right">원가</TableHead>
                  <TableHead className="text-right">차감 {POINT_NAME}</TableHead>
                  <TableHead className="text-right">실수령</TableHead>
                  <TableHead className="pr-4 text-right">마진</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {daily.map((d) => {
                  const e = econ(d);
                  return (
                    <TableRow key={d.day}>
                      <TableCell className="px-4 tabular-nums">{d.day}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(d.calls)}</TableCell>
                      <TableCell className="text-right tabular-nums">{won(e.cost)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(d.charged)}</TableCell>
                      <TableCell className="text-right tabular-nums">{won(e.revenue)}</TableCell>
                      <TableCell className="pr-4 text-right">
                        <Margin margin={e.margin} rate={e.rate} />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>
    </>
  );
}

function Margin({ margin, rate }: { margin: number; rate: number | null }) {
  return (
    <div className="flex flex-col items-end tabular-nums">
      <span className={cn(margin < 0 ? "text-rose-400" : "text-emerald-400")}>{won(margin)}</span>
      {rate !== null && <span className="text-xs text-muted-foreground">{Math.round(rate * 100)}%</span>}
    </div>
  );
}

/** 텍스트는 토큰, 이미지는 장수, 음성은 글자 수 */
function UsageAmount({ sums, kinds }: { sums: UsageSums; kinds: string[] }) {
  if (sums.promptTokens + sums.completionTokens > 0) {
    const cached = sums.cachedReadTokens + sums.cacheWriteTokens > 0;
    return (
      <div className="flex flex-col gap-0.5 tabular-nums">
        <span>입력 {compact(sums.promptTokens)}</span>
        {cached && (
          <span>
            캐시 읽기 {compact(sums.cachedReadTokens)} · 쓰기 {compact(sums.cacheWriteTokens)}
          </span>
        )}
        {sums.completionTokens > 0 && <span>출력 {compact(sums.completionTokens)}</span>}
      </div>
    );
  }
  if (sums.units > 0) {
    const images = kinds.some((k) => k === "image" || k === "image_edit");
    return <span className="tabular-nums">{images ? `${num(sums.units)}장` : `${compact(sums.units)}자`}</span>;
  }
  return <span>-</span>;
}
