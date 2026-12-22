import type { CreativeReport } from "@/lib/queries/creative-funnel";

export function rate(count: number, base: number) {
  return base > 0 ? (100 * count / base).toFixed(1) + "%" : "—";
}

export function funnelSteps(row: CreativeReport) {
  // 5회 전에 가입하거나 이관한 방에 새 글을 보내기 전에 충전할 수 있다.
  const steps = [
    ["체험 유입", row.entries, "", 0],
    ["첫 답변", row.started, "체험 유입", row.entries],
    ["5회 완료", row.completed, "첫 답변", row.started],
    ["신규 가입", row.joined, "첫 답변", row.started],
    ["대화 재개", row.resumed, "신규 가입", row.joined],
    ["첫 결제", row.converted, "신규 가입", row.joined],
  ] as const;
  return steps.map(([label, count, basis, base]) => ({
    label, count, basis, conversion: rate(count, base), loss: rate(base - count, base), lost: basis ? base - count : null,
  }));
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
