import { formatDateTime, num } from "@/components/admin/format";
import { issues, type SyncState } from "@/lib/ads/spend";
import { acquisitionChannels, unitSpend, type Acquisition, type AcquisitionReport, type MemberReport } from "@/lib/queries/ad-acquisition";
import { cn } from "@/lib/utils";
import { MetaPositions } from "./meta-positions";
import { DailySpend } from "./daily-spend";

const won = (n: number | null) => n === null ? "—" : num(n) + "원";
const label = { youtube: "유튜브 쇼츠", meta: "메타 · 릴스 소재" };

function Updated({ state }: { state?: SyncState }) {
  return <>
    {state?.last ? formatDateTime(state.last).slice(5) : "수집 전"}
    {state?.issue || state?.stale ? <span className="block text-amber-700 dark:text-amber-400">
      {state.issue ? issues[state.issue] : "갱신 지연"}
    </span> : null}
  </>;
}

function Spend({ row }: { row: Acquisition }) {
  if (row.spend === null) return <>미수집</>;
  return <>{won(row.spend)}{(row.incomplete || row.fixed) &&
    <span className="block text-xs font-normal text-muted-foreground">
      {[row.incomplete && "일부 집계", row.fixed && "보정 포함"].filter(Boolean).join(" · ")}
    </span>}</>;
}

function MemberBasis({ members, first }: { members: MemberReport; first: string }) {
  const { signups, linked, before, during, duringCpa, excluded, filteredCpa } = members;
  return <>
    <p className="text-[13px] font-medium text-foreground">
      광고 연결 {num(linked)}명 · 그 외 {num(signups - linked)}명
      {before > 0 && <> (집행 전 {num(before)}명 포함)</>}
    </p>
    {before > 0 && <p>광고 기록이 시작된 {first.replaceAll("-", ".")}부터는 <b className="text-foreground">{num(during)}명</b> 가입
      {duringCpa !== null && <> · 1명당 <b className="text-foreground">{won(duringCpa)}</b></>}</p>}
    <p>클로즈베타 제작자와 관리자·초기 테스트·심사 계정은 제외했어요. 자연 유입과 출처 미확인 가입도 포함해요.</p>
    {signups > 0 && <p>매체별 단가는 각 광고비를 전체 {num(signups)}명으로 나눈 값이에요. 출처가 없는 회원을 매체별로 나누지 않아요.</p>}
    {excluded > 0 && <p>방문 분석의 사내망·내부 계정 필터까지 적용하면 {num(excluded)}명이 더 빠져 {num(signups - excluded)}명, 1명당 {won(filteredCpa)}이에요.</p>}
  </>;
}

export function AcquisitionSummary({ report, states, members }: {
  report: AcquisitionReport; states: SyncState[]; members: MemberReport | null;
}) {
  const { total } = report;
  return <>
    <section aria-label="매체별 광고비와 신규 가입" className="rounded-2xl border bg-card px-3 tabular-nums sm:px-5">
      <dl className="grid grid-cols-3 divide-x border-b py-4 sm:py-5">
        {[
          [total.incomplete ? "확인된 광고비" : "두 매체 광고비", won(total.spend)],
          [members ? "전체 가입" : "광고 연결 가입", num(members?.signups ?? total.signups) + "명"],
          ["가입 1명당", won(members ? members.cpa : total.cpa)],
        ].map(([title, value], i) => <div key={title} className="min-w-0 px-2 first:pl-0 last:pr-0 sm:px-6 sm:first:pl-2">
          <dt className="text-xs font-medium text-muted-foreground sm:text-sm">{title}</dt>
          <dd className={cn("mt-1 break-all text-base font-bold tracking-tight min-[380px]:text-lg sm:text-2xl lg:text-3xl", i === 2 && "text-primary")}>{value}</dd>
        </div>)}
      </dl>
      <table className="mt-2 w-full text-right text-[13px] sm:text-sm [&_td]:py-2.5 sm:[&_td]:px-2 sm:[&_th]:px-2">
        <caption className="sr-only">매체별 지출, {members ? "전체 가입" : "광고 연결 가입"} 기준 단가와 수집 시각</caption>
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b [&_th]:py-2 [&_th]:font-medium">
            <th scope="col" className="text-left">매체</th><th scope="col">광고비</th><th scope="col">{members ? "지출 비중" : "신규 가입"}</th>
            <th scope="col">{members ? "전체 1명당" : "가입 1명당"}</th><th scope="col" className="hidden sm:table-cell">최근 수집</th>
          </tr>
        </thead>
        <tbody>{acquisitionChannels.map(channel => {
          const r = report[channel];
          const state = states.find(s => s.channel === channel);
          return <tr key={channel} className="border-b border-border/70">
            <th scope="row" className="py-2.5 text-left font-semibold">
              <span className={cn("mr-1 inline-block size-2 rounded-full sm:mr-2 sm:size-2.5", channel === "youtube" ? "bg-[#eb655c]" : "bg-primary")} />
              {label[channel]}
              <span className="mt-1 block text-[11px] font-normal text-muted-foreground sm:hidden"><Updated state={state} /></span>
            </th>
            <td><Spend row={r} /></td>
            {members ? <td>{total.spend && !total.incomplete && r.spend !== null ? (r.spend * 100 / total.spend).toFixed(1) + "%" : "—"}</td> :
            <td>{num(r.signups)}명{r.auth > 0 && <span className="block text-[11px] text-muted-foreground md:ml-2 md:inline md:text-xs">인증 경로 {num(r.auth)}명</span>}</td>}
            <td className="font-semibold">{won(members ? unitSpend(r, members.signups) : r.cpa)}</td>
            <td className="hidden text-muted-foreground sm:table-cell"><Updated state={state} /></td>
          </tr>;
        })}</tbody>
      </table>
      <div className="space-y-0.5 py-3 text-xs leading-5 break-keep text-muted-foreground sm:py-4">
        {members ? <MemberBasis members={members} first={report.first} /> :
        <p>가입 1명당 비용은 광고비를 방문 후 24시간 안에 가입한 계정 수로 나눈 값이에요. 로그인·가입 화면에만 출처가 남은 계정도 한 번만 포함해요.</p>}
        <p>메타는 인스타그램 릴스와 피드, Facebook, 제휴 앱 등에 노출한 A·B 소재 합계예요. 가입 기록으로는 노출 위치를 구분할 수 없어요.</p>
        {report.daily.length <= 90
          ? <MetaPositions key={report.from + report.today} from={report.from} today={report.today} />
          : <p>노출 위치별 지출은 최근 90일 이내의 기간을 선택해 확인하세요.</p>}
        {report.last && report.last < report.today && <p>마지막 광고 기록은 {report.last.replaceAll("-", ".")}이에요. 이후 금액은 확인되지 않았어요.</p>}
        {report.expired && <p>체험 이관 기록 보관 기간이 지난 날짜가 있어 광고 연결 가입 수가 줄어들 수 있어요. 해당 기간의 광고 연결 단가는 표시하지 않아요.</p>}
        {total.incomplete && <p className="font-semibold text-amber-700 dark:text-amber-400">
          광고비가 빠진 날짜나 소재가 있어요. 확인된 금액만 더하고 해당 기간의 가입당 비용은 표시하지 않아요.
        </p>}
      </div>
    </section>
    <DailySpend key={report.from + report.today} daily={members?.daily ?? report.daily} members={!!members} prior={members?.priorToTable ?? 0} />
  </>;
}
