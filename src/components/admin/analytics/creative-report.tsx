"use client";

import { useState, useTransition } from "react";
import { ChevronDown, PencilLine } from "lucide-react";
import { saveAdCosts } from "@/app/(main)/admin/analytics/ads/actions";
import { num } from "@/components/admin/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CREATIVES, type Creative } from "@/lib/ads/creatives";
import { efficiency, funnelSteps, rate } from "@/lib/ads/metrics";
import type { CreativeReport } from "@/lib/queries/creative-funnel";
import { cn } from "@/lib/utils";

const won = (n: number | null) => n === null ? "—" : num(n) + "원";

function CostEditor({ rows, days }: { rows: CreativeReport[]; days: string[] }) {
  const [day, setDay] = useState(days[0]);
  const [edits, setEdits] = useState<Partial<Record<Creative, string>>>({});
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  const changed = Object.keys(edits).length > 0;
  const updates = rows.flatMap(row => {
    const value = edits[row.creative]?.trim();
    if (value === undefined) return [];
    const valid = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value);
    const amount = !value ? null : valid ? Number(value.replaceAll(",", "")) : NaN;
    const previous = row.costs[day] ?? null;
    return amount === previous ? [] : [{ creative: row.creative, amount, previous }];
  });
  const invalid = updates.some(({ amount }) => amount !== null && (!Number.isSafeInteger(amount) || amount > 99_999_999_999));
  const clears = updates.filter(u => u.amount === null).length;
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium">
        <PencilLine className="size-4 text-primary" /> 일별 광고비 입력·수정
        <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
      </summary>
      <form className="space-y-3 border-t p-4" onSubmit={e => {
        e.preventDefault();
        if (!updates.length || invalid || pending) return;
        start(async () => {
          try {
            const result = await saveAdCosts({ day, updates });
            if (!result.ok) return setNotice(result.error);
            setEdits({});
            setNotice(day + " 광고비를 저장했어요.");
          } catch { setNotice("저장하지 못했어요. 연결을 확인하고 다시 시도해 주세요."); }
        });
      }}>
        <p className="break-keep text-xs leading-relaxed text-muted-foreground">
          매체에서 확인한 하루 실지출을 원 단위로 입력하세요. 같은 소재를 여러 광고 세트에서 집행했다면 합산하세요. 지출이 없으면 0을 입력하세요. 직접 수정한 금액은 자동 갱신에서 제외합니다. 비워서 저장하면 최근 수집액으로 돌아가며, 수집액이 없으면 삭제됩니다.
        </p>
        <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
          집행일
          <select value={day} disabled={pending || changed} onChange={e => { setDay(e.target.value); setNotice(""); }}
            className="h-10 rounded-lg border bg-background px-3 text-sm">
            {days.map(d => {
              const missing = rows.filter(r => r.visitDays.includes(d) && r.costs[d] === undefined).length;
              return <option key={d} value={d}>{d}{missing ? " · 미입력 " + missing + "개" : ""}</option>;
            })}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {rows.map(r => (
            <label key={r.creative} className="space-y-1.5 text-xs font-medium">
              <span>{CREATIVES[r.creative].label}</span>
              <Input aria-label={CREATIVES[r.creative].label} className="text-right tabular-nums" inputMode="numeric" disabled={pending} maxLength={16} placeholder="미입력"
                value={edits[r.creative] ?? r.costs[day]?.toLocaleString("ko-KR") ?? ""}
                onChange={e => { setEdits({ ...edits, [r.creative]: e.target.value }); setNotice(""); }} />
              {r.fixedDays.includes(day) && <span className="text-muted-foreground">수동 보정{r.originals[day] != null && " · 수집 " + won(r.originals[day])}</span>}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!updates.length || invalid || pending}>{pending ? "저장 중…" : "광고비 저장"}</Button>
          {changed && <Button type="button" variant="outline" disabled={pending} onClick={() => { setEdits({}); setNotice(""); }}>수정 취소</Button>}
          <span role="status" className="text-xs">{notice || (invalid ? "0원 이상 11자리 이내의 정수만 입력하세요." : clears ? "저장하면 " + clears + "개 수동 값을 해제해요." : "")}</span>
        </div>
      </form>
    </details>
  );
}

export function CreativeResults({ rows, days }: { rows: CreativeReport[]; days: string[] }) {
  const [selected, setSelected] = useState<Creative>(rows.find(r => r.visitors > 0)?.creative ?? rows[0].creative);
  const [mode, setMode] = useState<"전환율" | "이탈률" | "매출·비용">("전환율");
  const sales = mode === "매출·비용";
  const current = rows.find(r => r.creative === selected)!;
  const metrics = efficiency(current);
  return (
    <div className="grid min-w-0 gap-3">
      <CostEditor rows={rows} days={days} />
      <div className="overflow-hidden rounded-2xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
          <div className="flex gap-1" role="group" aria-label="소재 비교 기준">
            {(["전환율", "이탈률", "매출·비용"] as const).map(option => (
              <Button key={option} type="button" variant={mode === option ? "default" : "ghost"} aria-pressed={mode === option}
                className="h-9 rounded-lg px-3 text-sm" onClick={() => setMode(option)}>{option}</Button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">{sales ? "전체 광고 방문 · 계정 기준" : "체험 브라우저 수와 항목별 " + mode}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right text-sm tabular-nums [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-2">
            <caption className="sr-only">광고 소재별 유입, 가입, 결제와 광고비 비교</caption>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr><th className="sticky left-0 bg-muted text-left">광고 소재</th>
                {sales
                  ? ["방문", "신규 가입", "신규 첫 결제", "전체 첫 결제", "결제자", "순충전액", "광고비"].map(h => <th key={h}>{h}</th>)
                  : funnelSteps(current).map(step => <th key={step.label}>
                    {step.label}
                    {step.basis && <span className="block text-[11px] font-normal">{step.basis} 대비</span>}
                  </th>)}
                <th>ROAS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const m = efficiency(r);
                const active = r.creative === selected;
                return <tr key={r.creative} className={cn("border-t border-border/60", active && "bg-primary/5")}>
                  <th scope="row" className="sticky left-0 bg-card text-left">
                    <button type="button" className={cn("min-h-9 cursor-pointer text-left font-medium underline-offset-4 hover:underline", active && "font-bold text-primary underline")}
                      aria-pressed={active} aria-controls="creative-flow" onClick={() => setSelected(r.creative)}>
                      {CREATIVES[r.creative].label}
                    </button>
                  </th>
                  {sales ? <>
                  <td>{num(r.visitors)}</td>
                  <td>{num(r.signups)} <span className="text-xs text-muted-foreground">{rate(r.signups, r.visitors)}</span></td>
                  <td>{num(r.firstPayers)}</td>
                  <td>{num(r.firstCharges)}</td>
                  <td>{num(r.payers)}</td>
                  <td>{won(r.revenue)}</td>
                  <td>{m.spend === null ? "미입력" : won(m.spend)}{m.spend !== null && m.missing.length > 0 && " (일부)"}</td>
                  </> : funnelSteps(r).map((step, index) => (
                    <td key={step.label}>
                      <span className="block font-medium">{num(step.count)}</span>
                      {index > 0 && <span className="block text-xs text-muted-foreground">{mode === "전환율" ? step.conversion : step.loss}</span>}
                    </td>
                  ))}
                  <td className="font-semibold">{m.roas}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        <section id="creative-flow" aria-live="polite" className="border-t p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>광고비 {won(metrics.spend)}</span><span>순충전액 {won(current.revenue)}</span><span>ROAS {metrics.roas}</span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-semibold">{CREATIVES[selected].label} · 단계별 전환</h3>
            <span className="text-xs text-muted-foreground">{selected}</span>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">첫 답변을 받은 뒤 언제 가입해도 포함해요. 대화를 재개하기 전에 결제한 경우도 첫 결제로 세요.</p>
          <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-muted/60 p-3 text-xs tabular-nums">
            {([["조기 가입", current.earlyJoined], ["5회 후 가입", current.joined - current.earlyJoined],
              ["재개 후 첫 결제", current.paidAfterResume]] as const).map(([label, value]) => (
              <div key={label} className="break-keep"><span className="text-muted-foreground">{label}</span>
                <strong className="mt-1 block text-base">{num(value)}</strong>
              </div>
            ))}
          </div>
          <div className="my-4 grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-x-3 gap-y-3 text-right text-sm tabular-nums sm:gap-x-6">
            <span className="col-span-2 text-left text-xs text-muted-foreground">단계</span>
            {["브라우저", "전환율", "이탈률"].map(h => <span key={h} className="text-xs text-muted-foreground">{h}</span>)}
            {funnelSteps(current).map(s => (
              <div key={s.label} className="contents">
                <span className="text-left text-[13px] font-medium">{s.label}
                  {s.basis && <span className="block text-[11px] font-normal text-muted-foreground">{s.basis} 대비</span>}
                </span>
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: current.entries ? rate(s.count, current.entries) : "0%" }} />
                </div>
                <span>{num(s.count)}</span><span className="font-medium">{s.conversion}</span>
                <span className="text-muted-foreground">{s.loss}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-3 text-xs leading-relaxed tabular-nums sm:text-sm">
            <span>체험 유입 → 첫 결제 <b>{rate(current.converted, current.entries)}</b></span>
            <span>신규 가입당 <b>{won(metrics.signupCost)}</b></span>
            <span>신규 첫 결제당 <b>{won(metrics.payerCost)}</b></span>
          </div>
          {metrics.missing.length > 0 && <p className="mt-2 text-xs leading-5 text-muted-foreground">
            방문이 있었던 날 중 {metrics.missing.length}일의 광고비가 빠져 있어요. 위에서 입력하면 ROAS와 획득 비용을 계산합니다.
          </p>}
        </section>
      </div>
      <details className="text-xs leading-relaxed text-muted-foreground">
        <summary className="cursor-pointer py-1 font-medium">집계 기준과 매출 계산법</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>체험 유입은 2026년 12월 21일 17시 2분 이후 방문부터 집계해요. 항목마다 같은 브라우저는 한 번만 세요. 신규 가입은 첫 답변 이후 5회 완료 전 가입과 완료 후 가입을 모두 포함해요.</li>
          <li>대화 재개는 가입 후 24시간 안에 이관된 방에서 직접 새 메시지를 보낸 경우예요. 첫 결제는 재개 여부와 관계없이 해당 소재로 가입하고 첫 유료 충전까지 한 경우예요.</li>
          <li>매출·비용 표는 체험을 건너뛴 가입과 기존 회원 결제도 포함해요. 신규 첫 결제는 가입과 첫 충전이 모두 이 소재에 연결된 계정 수예요. 전체 첫 결제에는 다른 경로로 가입한 회원의 첫 충전도 포함돼요. 두 수를 더하지 마세요.</li>
          <li>가입과 충전은 각각 직전 24시간 안에 계정에 연결된 마지막 광고 방문 한 곳에 반영해요. 로그인·가입 화면은 원래 작품 방문을 덮어쓰지 않아요. 아직 24시간이 지나지 않은 수치는 달라질 수 있어요.</li>
          <li>ROAS는 순충전액 ÷ 광고비 × 100입니다. 실제 수동 충전에서 환불액을 빼고 시험 결제·자동 충전·이용권은 제외해요. 분모가 0이면 —로 표시해요. 직접 보정한 날은 수집액 대신 보정액을 씁니다. 방문이 없는 날도 지출이 있었다면 포함해 주세요.</li>
        </ul>
      </details>
    </div>
  );
}
