"use client";

import { useState, useTransition } from "react";
import { readMetaPositions } from "@/app/(main)/admin/analytics/ads/actions";
import { formatDateTime, num } from "@/components/admin/format";

type Result = Awaited<ReturnType<typeof readMetaPositions>>;

export function MetaPositions({ from, today }: { from: string; today: string }) {
  const [result, setResult] = useState<Result>();
  const [pending, start] = useTransition();
  const rows = result?.ok ? result.data.rows : [];
  const sum = (key: "reels" | "instagram" | "total") => num(rows.reduce((total, r) => total + r[key], 0));
  return <div className="pt-1">
    <button type="button" disabled={pending} className="cursor-pointer font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-60"
      aria-expanded={!!result?.ok}
      onClick={() => {
        if (result?.ok) return setResult(undefined);
        start(async () => {
          try { setResult(await readMetaPositions(from, today)); }
          catch { setResult({ ok: false, error: "광고비를 불러오지 못했어요. 다시 시도해 주세요." }); }
        });
      }}>{pending ? "메타에서 조회 중…" : result?.ok ? "노출 위치 접기" : "인스타그램 릴스 지출만 확인"}</button>
    {result && !result.ok && <p role="status">{result.error}</p>}
    {result?.ok && <>
      <p className="mt-2">{formatDateTime(result.data.at)} 조회 · 릴스는 인스타그램에, 인스타그램은 메타 전체에 포함돼요. 조회 시각과 수동 보정에 따라 위 표와 금액이 다를 수 있어요.</p>
      <div className="mt-2 max-h-72 overflow-auto rounded-lg border">
        <table className="w-full text-right text-foreground [&_td]:px-2 [&_th]:px-2 [&_tr]:h-8">
          <caption className="sr-only">메타 노출 위치별 일별 지출 원본, 원 단위</caption>
          <thead className="sticky top-0 bg-muted"><tr><th className="text-left">날짜</th><th>인스타 릴스</th><th>인스타 전체</th><th>메타 전체</th></tr></thead>
          <tbody>
            <tr className="font-bold"><th className="text-left">합계</th><td className="text-primary">{sum("reels")}</td><td>{sum("instagram")}</td><td>{sum("total")}</td></tr>
            {rows.map(r => <tr key={r.day} className="border-t"><th scope="row" className="text-left font-normal">{r.day.slice(5).replace("-", ".")}</th>
              <td>{num(r.reels)}</td><td>{num(r.instagram)}</td><td>{num(r.total)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </>}
  </div>;
}
