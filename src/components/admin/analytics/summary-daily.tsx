"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { num } from "@/components/admin/format";
import type { Summary } from "@/lib/queries/analytics-summary";
import { cn } from "@/lib/utils";

const FIRST = 7;

export function SummaryDaily({ daily, capped }: { daily: Summary["daily"]; capped: boolean }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const max = Math.max(1, ...daily.map(r => r.visitors));
  return <section aria-labelledby={id} className="space-y-3">
    <div className="flex items-baseline justify-between gap-2">
      <h2 id={id} className="text-lg font-bold">날짜별</h2>
      <p className="text-xs text-muted-foreground">{capped ? "최근 30일 · " : ""}금액은 원 단위</p>
    </div>
    <div className="overflow-hidden rounded-2xl border bg-card px-2 py-1 sm:px-4 sm:py-2">
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs whitespace-nowrap tabular-nums sm:text-sm [&_td]:px-1 [&_th]:px-1 sm:[&_td]:px-2 sm:[&_th]:px-2">
          <caption className="sr-only">날짜별 방문자, 체험 대화, 가입, 광고비와 매출</caption>
          <thead className="text-muted-foreground sm:text-[13px]">
            <tr className="border-b [&_th]:py-2.5 [&_th]:font-medium">
              <th scope="col" className="text-left">날짜</th>
              <th scope="col" className="hidden md:table-cell"><span className="sr-only">방문 규모</span></th>
              <th scope="col">방문자</th><th scope="col">체험</th><th scope="col">가입</th><th scope="col">광고비</th><th scope="col">매출</th>
            </tr>
          </thead>
          <tbody id={id + "-rows"}>
            {(expanded ? daily : daily.slice(0, FIRST)).map(r => (
              <tr key={r.day} className="border-b border-border/70 last:border-0 hover:bg-muted/50 [&_td]:py-2">
                <th scope="row" className="text-left font-normal"><time dateTime={r.day}>{r.day.slice(5).replace("-", ".")}</time></th>
                <td className="hidden w-1/3 md:table-cell">
                  <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: r.visitors * 100 / max + "%" }} />
                  </div>
                </td>
                <td>{num(r.visitors)}</td>
                <td>{r.trials === null ? "—" : num(r.trials)}</td>
                <td className="font-semibold">{num(r.signups)}</td>
                <td>{r.spend === null ? (r.incomplete ? "미수집" : "—") : num(r.spend) + (r.incomplete ? "*" : "")}</td>
                <td>{num(r.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {daily.some(r => r.incomplete && r.spend !== null) && <p className="border-t px-1 py-2 text-xs text-muted-foreground">* 일부만 확인된 금액이에요.</p>}
      {daily.length > FIRST && <div className="flex justify-center border-t py-2.5">
        <button type="button" className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-primary/50 px-5 text-sm font-semibold text-primary hover:bg-accent"
          aria-expanded={expanded} aria-controls={id + "-rows"} onClick={() => setExpanded(!expanded)}>
          {expanded ? "최근 7일만 보기" : "이전 날짜 보기"} <ChevronDown className={cn("size-4", expanded && "rotate-180")} />
        </button>
      </div>}
    </div>
  </section>;
}
