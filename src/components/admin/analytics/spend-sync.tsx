"use client";

import { useState, useTransition } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import { formatDateTime } from "@/components/admin/format";
import { Button } from "@/components/ui/button";
import { importAdReport, manageGoogleScript, refreshAdApis } from "@/app/(main)/admin/analytics/ads/actions";
import { channels, channelOf, media, methods, issues, type Channel, type SyncState } from "@/lib/ads/spend";
import { creativeKeys } from "@/lib/ads/creatives";

export function SpendSync({ states }: { states: SyncState[] }) {
  const [channel, setChannel] = useState<Channel>("youtube");
  const [report, setReport] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  const google = states.some(s => s.channel === "youtube" && s.connected);
  const api = states.some(s => s.channel !== "youtube" && s.connected);
  function run(task: () => Promise<string>) {
    setNotice("");
    start(async () => {
      try { setNotice(await task()); }
      catch { setNotice("작업을 완료하지 못했어요. 연결 상태를 확인하고 다시 시도해 주세요."); }
    });
  }
  function script(mode: "issue" | "revoke") {
    if (google && !confirm("지금 연결한 Google Ads 스크립트의 전송 키가 바로 만료됩니다. 계속할까요?")) return;
    run(async () => {
      const result = await manageGoogleScript(mode);
      if (!result.ok) return result.error;
      if (!result.data) return "유튜브 전송 키를 폐기했어요.";
      try { await navigator.clipboard.writeText(result.data); }
      catch { return "복사가 차단됐어요. 클립보드 권한을 확인하고 재발급하세요."; }
      return "스크립트를 복사했어요. 아른 Google Ads의 새 스크립트에 붙여 넣고 미리보기 후 매일 실행하도록 예약하세요.";
    });
  }
  return (
    <section className="rounded-xl border bg-card text-sm" aria-label="광고비 수집 상태">
      <div className="grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {states.map(s => {
          const status = s.issue ? issues[s.issue] : s.stale ? "갱신 지연" : s.via ? methods[s.via] : s.connected ? "첫 수집 대기" : "연결 필요";
          return <div key={s.channel} className="flex flex-col gap-1 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong>{media[s.channel]}</strong>
              <span className={s.issue || s.stale || !s.last ? "text-xs text-muted-foreground" : "text-xs text-primary"}>{status}</span>
            </div>
            <p className="text-xs tabular-nums text-muted-foreground">{s.last ? formatDateTime(s.last) + " 수집 · " + s.through?.slice(5) + "까지" : "아직 수집한 지출이 없어요"}</p>
          </div>;
        })}
      </div>
      <details className="group border-t">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium">
          <RefreshCw className="size-4 text-primary" /> 광고비 자동 수집·보고서
          <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
        </summary>
        <div className="space-y-4 px-4 pb-4 text-xs leading-5">
          <p>한국 시간 기준으로 당일 지출은 잠정치입니다. 매일 최근 8일을 다시 조회하며 수동으로 보정한 금액은 유지합니다.</p>
          <div className="space-y-2">
            <h3 className="text-sm font-medium">유튜브 쇼츠 · {google ? "전송 키 발급됨" : "전송 키 미발급"}</h3>
            <p>아른 Google Ads의 도구 → 일괄 작업 → 스크립트에 등록해 매일 실행하세요. 복사한 코드에는 쇼츠 비용만 전송하는 키가 들어 있습니다. 외부에 공유하지 마세요.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => script("issue")}>{google ? "스크립트 재발급·복사" : "스크립트 발급·복사"}</Button>
              {google && <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => script("revoke")}>전송 키 폐기</Button>}
            </div>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-medium">메타·틱톡 API</h3>
            <p>매일 오전 9시 15분에 연결된 매체를 조회합니다. {states.filter(s => s.channel !== "youtube").map(s => media[s.channel] + (s.connected ? " 연결 설정됨" : " 조회 토큰 필요")).join(" · ")}</p>
            {api && <Button variant="outline" size="sm" type="button" disabled={pending} onClick={() => run(async () => {
              const result = await refreshAdApis();
              return result.ok ? result.data : result.error;
            })}>연결된 매체 지금 조회</Button>}
          </div>
          <form className="grid gap-2 border-t pt-3" onSubmit={event => {
            event.preventDefault();
            run(async () => {
              const result = await importAdReport(channel, report);
              if (!result.ok) return result.error;
              setReport("");
              return media[channel] + " 보고서 " + result.data + "건을 반영했어요.";
            });
          }}>
            <label className="flex flex-wrap items-center gap-3 text-sm font-medium">보고서 매체
              <select className="rounded-lg border bg-background px-2 py-1.5" disabled={pending || !!report} value={channel}
                onChange={e => { setChannel(e.target.value as Channel); setNotice(""); }}>
                {channels.map(c => <option key={c} value={c}>{media[c]}</option>)}
              </select>
            </label>
            <p>최근 90일의 집행일, 소재 키, 원화 지출 합계를 쉼표나 탭으로 구분해 한 줄씩 넣으세요. 같은 소재의 광고 세트는 합산하고 확인한 금액만 넣으세요.</p>
            <p className="break-all font-mono">{creativeKeys.filter(c => channelOf(c) === channel).join(" · ")}</p>
            <textarea aria-label="일별 지출 보고서" className="min-h-20 w-full rounded-lg border bg-background p-2 font-mono text-sm"
              placeholder="YYYY-MM-DD,소재 키,원" disabled={pending} value={report} maxLength={15000} onChange={e => setReport(e.target.value)} />
            <Button size="sm" type="submit" className="w-fit" disabled={pending || !report.trim()}>보고서 반영</Button>
          </form>
          <p role="status">{pending ? "처리 중…" : notice}</p>
        </div>
      </details>
    </section>
  );
}
