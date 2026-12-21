import type { CreativeReport } from "@/lib/queries/creative-funnel";

export function rate(count: number, base: number) {
  return base > 0 ? (100 * count / base).toFixed(1) + "%" : "—";
}

export function funnelSteps(row: CreativeReport) {
  const steps = [
    ["체험 유입", row.entries], ["첫 답변", row.started], ["5회 완료", row.completed],
    ["신규 가입", row.joined], ["대화 재개", row.resumed], ["첫 결제", row.converted],
  ] as const;
  return steps.map(([label, count], i) => {
    const previous = steps[i - 1]?.[1] ?? 0;
    return { label, count, conversion: rate(count, previous), loss: rate(previous - count, previous), lost: i ? previous - count : null };
  });
}

export function efficiency(row: Pick<CreativeReport, "costs" | "visitDays" | "revenue" | "signups" | "firstPayers">) {
  const amounts = Object.values(row.costs);
  const spend = amounts.reduce((sum, n) => sum + n, 0);
  const missing = row.visitDays.filter(day => row.costs[day] === undefined);
  const ready = amounts.length > 0 && !missing.length;
  const unit = (count: number) => ready && spend > 0 && count > 0 ? Math.round(spend / count) : null;
  return { spend: amounts.length ? spend : null, missing, roas: ready ? rate(row.revenue, spend) : "—",
    signupCost: unit(row.signups), payerCost: unit(row.firstPayers) };
}
