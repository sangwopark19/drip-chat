"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { num } from "@/components/admin/format";
import type { Acquisition, AcquisitionReport } from "@/lib/queries/ad-acquisition";
import { cn } from "@/lib/utils";

function amount(row: Acquisition) {
  if (row.spend === null) return row.incomplete ? "미수집" : "—";
  return num(row.spend) + (row.incomplete ? "*" : "");
}

export function DailySpend({ daily, members, prior }: { daily: AcquisitionReport["daily"]; members: boolean; prior: number }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const max = Math.max(1, ...daily.map(r => r.total.spend ?? 0));
  return <section aria-labelledby={id} className="space-y-3">
    <div className="flex items-baseline justify-between gap-2">
      <h2 id={id} className="text-lg font-bold">일별 광고비</h2>
      <p className="text-xs text-muted-foreground">원 단위 · {members ? "가입일" : "광고 방문일"} 기준 · 오늘은 집계 중</p>
    </div>
    <div className="overflow-hidden rounded-2xl border bg-card px-2 py-1 sm:px-4 sm:py-2">
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs whitespace-nowrap tabular-nums sm:text-sm [&_td]:px-1 [&_th]:px-1 sm:[&_td]:px-2 sm:[&_th]:px-2">
          <caption className="sr-only">일별 광고비와 {members ? "전체 가입" : "광고 연결 가입"} 및 가입당 비용</caption>
          <thead className="text-muted-foreground sm:text-[13px]">
            <tr className="border-b [&_th]:py-2.5 [&_th]:font-medium">
              <th scope="col" className="text-left">날짜</th><th scope="col">유튜브</th><th scope="col">메타</th>
              <th scope="col" className="hidden md:table-cell"><span className="sr-only">지출 규모</span></th>
              <th scope="col">합계</th><th scope="col">가입</th><th scope="col">가입 1명당</th>
            </tr>
          </thead>
          <tbody id={id + "-rows"}>
            {(expanded ? daily : daily.slice(0, 7)).map(({ day, youtube, meta, total }) => (
              <tr key={day} className="border-b border-border/70 last:border-0 hover:bg-muted/50 [&_td]:py-2">
                <th scope="row" className="text-left font-normal">
                  <time dateTime={day} title={day}>{day.slice(day.slice(0, 4) === daily[0].day.slice(0, 4) ? 5 : 2).replaceAll("-", ".")}</time>
                </th>
                <td>{amount(youtube)}</td>
                <td>{amount(meta)}</td>
                <td className="hidden w-1/3 md:table-cell">
                  <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                    <div className="bg-[#eb655c]" style={{ width: (youtube.spend ?? 0) * 100 / max + "%" }} />
                    <div className="bg-primary" style={{ width: (meta.spend ?? 0) * 100 / max + "%" }} />
                  </div>
                </td>
                <td className="font-semibold">{amount(total)}</td>
                <td>{num(total.signups)}</td>
                <td>{total.cpa === null ? "—" : num(total.cpa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {prior > 0 && <p className="border-t px-1 py-2 text-xs text-muted-foreground">
        표에 있는 기간의 가입 {num(daily.reduce((n, d) => n + d.total.signups, 0))}명과 집행 전 가입 {num(prior)}명을 합쳐 누적 단가를 계산해요.
      </p>}
      {daily.some(r => r.total.incomplete && r.total.spend !== null) &&
        <p className="border-t px-1 py-2 text-xs text-muted-foreground">* 일부만 확인된 금액이에요.</p>}
      {daily.length > 7 && <div className="flex justify-center border-t py-2.5">
        <button type="button" className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-primary/50 px-5 text-sm font-semibold text-primary hover:bg-accent"
          aria-expanded={expanded} aria-controls={id + "-rows"} onClick={() => setExpanded(!expanded)}>
          {expanded ? "최근 7일만 보기" : "이전 날짜 보기"} <ChevronDown className={cn("size-4", expanded && "rotate-180")} />
        </button>
      </div>}
    </div>
  </section>;
}
