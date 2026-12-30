import { ChevronDown, ChevronRight } from "lucide-react";
import { formatDateTime, num } from "@/components/admin/format";
import { AdminLink } from "@/components/admin/navigation";
import type { SyncState } from "@/lib/ads/spend";
import { SOURCES } from "@/lib/analytics/source";
import { TRIAL_SINCE, VISITS_SINCE } from "@/lib/analytics/summary";
import { change, dotted, share, uncounted, won } from "@/lib/analytics/summary-text";
import type { Summary } from "@/lib/queries/analytics-summary";
import { cn } from "@/lib/utils";
import { SummaryDaily } from "./summary-daily";

const people = (n: number) => num(n) + "명";
const of = (base: string, rate: string | null) => rate && `${base}의 ${rate}`;

function Headline({ d, states }: { d: Summary; states: SyncState[] }) {
  const { ads, money } = d;
  const synced = states.filter(s => s.channel !== "tiktok");
  const last = synced.map(s => s.last).filter(v => v !== null).sort()[0];
  const late = synced.some(s => s.issue || s.stale);
  return <section aria-label="핵심 숫자" className="rounded-2xl border bg-card px-4 tabular-nums sm:px-6">
    <dl className="grid grid-cols-2 gap-y-5 py-5 lg:grid-cols-4 lg:divide-x">
      {([
        ["방문자", people(d.visitors), [change(d, "visitors")]],
        ["가입", people(d.signups), [change(d, "signups"), d.measured.visits && of("방문자", share(d.signups, d.visitors))]],
        ["매출", won(money.revenue), [change(d, "revenue"), money.orders > 0 && `결제 회원 ${people(money.buyers)} · ${num(money.orders)}건`]],
        ["가입 1명당 광고비", won(ads.cpa), [
          ads.spend !== null && `광고비 ${won(ads.spend)} ÷ 광고로 온 ${people(ads.signups)}`,
          ads.overall !== null && `전체 가입으로 나누면 ${won(ads.overall)}`,
        ]],
      ] as const).map(([title, value, notes], i) => <div key={title} className="min-w-0 pr-3 lg:px-6 lg:first:pl-0 lg:last:pr-0">
        <dt className="text-sm font-medium text-muted-foreground">{title}</dt>
        <dd className={cn("mt-1 text-2xl font-bold tracking-tight break-all sm:text-3xl", i === 3 && "text-primary")}>{value}</dd>
        {notes.map((text, j) => text && <dd key={j} className="mt-1 text-xs leading-5 break-keep text-muted-foreground">{text}</dd>)}
      </div>)}
    </dl>
    <div className="space-y-0.5 border-t py-3 text-xs leading-5 break-keep text-muted-foreground empty:hidden">
      {ads.spend !== null && <p className={cn(late && "font-semibold text-amber-700 dark:text-amber-400")}>
        광고비는 유튜브·메타만 더했어요.{last && ` ${formatDateTime(last).slice(5)}에 받은 금액이에요.`}{late && " 갱신이 늦어지고 있어요."}
      </p>}
      {ads.incomplete && <p className="font-semibold text-amber-700 dark:text-amber-400">광고비가 빠진 날짜나 소재가 있어 1명당 금액은 계산하지 않아요.</p>}
      {d.affiliate > 0 && <p>틱톡 제휴 앱에서 온 {people(d.affiliate)}은 방문자에서 뺐어요.</p>}
      {!d.measured.visits && <p>{dotted(VISITS_SINCE).slice(5)} 전에는 쿠키를 허용한 방문만 남아 방문자가 실제보다 적어요.</p>}
      {money.outside > 0 && <p>매출에는 제작자·내부 계정이 결제한 {won(money.outside)}이 들어 있어요.</p>}
    </div>
  </section>;
}

function Steps({ d }: { d: Summary }) {
  const visits = (n: number) => d.measured.visits ? of("방문자", share(n, d.visitors)) : null;
  const steps = [
    ["방문", d.visitors, null],
    ["체험 대화", d.trials, d.measured.trials ? visits(d.trials) : `${dotted(TRIAL_SINCE).slice(5)}부터 측정`],
    ["가입", d.signups, visits(d.signups)],
    ["가입 후 대화", d.chatted, of("가입", share(d.chatted, d.signups))],
    ["가입 후 결제", d.money.fresh, of("가입", share(d.money.fresh, d.signups))],
  ] as const;
  return <section aria-labelledby="steps" className="space-y-3">
    <h2 id="steps" className="text-lg font-bold">어디까지 갔나</h2>
    <ol className="rounded-2xl border bg-card px-4 tabular-nums sm:grid sm:grid-cols-5 sm:px-0 sm:py-5">
      {steps.map(([label, value, note], i) => <li key={label}
        className="relative flex items-baseline gap-2 border-b py-3 last:border-0 sm:block sm:border-0 sm:px-3 sm:py-0 sm:text-center">
        <span className="flex-1 text-sm font-medium text-muted-foreground">{label}</span>
        <span className="order-last text-lg font-bold sm:mt-1 sm:block sm:text-2xl">{people(value)}</span>
        {note && <span className="text-xs text-muted-foreground sm:mt-1 sm:block">{note}</span>}
        {i > 0 && <ChevronRight aria-hidden className="absolute top-1/2 -left-2 hidden size-4 -translate-y-1/2 text-muted-foreground sm:block" />}
      </li>)}
    </ol>
  </section>;
}

function Sources({ d }: { d: Summary }) {
  const ads = d.sources.filter(r => r.ad);
  const sum = (key: "visitors" | "signups") => ads.reduce((n, r) => n + r[key], 0);
  const visitors = d.measured.visits ? share(sum("visitors"), d.visitors) : null, signups = share(sum("signups"), d.signups);
  const linked = ads.reduce((n, r) => n + (r.source === "youtube_ad" || r.source === "meta_ad" ? r.signups : 0), 0);
  return <section aria-labelledby="sources" className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id="sources" className="text-lg font-bold">어디서 왔나</h2>
      {(visitors || signups) && <p className="text-sm text-muted-foreground">
        {visitors && <>방문자의 <b className="text-foreground">{visitors}</b></>}{visitors && signups && ", "}
        {signups && <>가입의 <b className="text-foreground">{signups}</b></>}가 광고로 왔어요
      </p>}
    </div>
    <div className="rounded-2xl border bg-card px-3 py-1 sm:px-5 sm:py-2">
      {d.sources.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">이 기간에는 방문이 없어요.</p> :
      <table className="w-full text-right text-[13px] tabular-nums sm:text-sm [&_td]:py-2.5 [&_td]:pl-2 [&_td]:whitespace-nowrap [&_th]:py-2.5 sm:[&_td]:pl-4">
        <caption className="sr-only">들어온 곳별 방문자, 가입과 광고비</caption>
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b [&_th]:font-medium [&_th:not(:first-child)]:pl-2 [&_th]:whitespace-nowrap">
            <th scope="col" className="text-left">들어온 곳</th><th scope="col" className="hidden md:table-cell"><span className="sr-only">방문 비중</span></th>
            <th scope="col">방문자</th><th scope="col">가입</th><th scope="col">가입률</th>
            <th scope="col" className="hidden sm:table-cell">광고비</th><th scope="col" className="hidden sm:table-cell">가입 1명당</th>
          </tr>
        </thead>
        <tbody>{d.sources.map(r => <tr key={r.source} className="border-b border-border/70 last:border-0">
          <th scope="row" className="text-left font-semibold break-keep">
            {SOURCES[r.source]}
            {r.spend !== null && <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground sm:hidden">
              광고비 {won(r.spend)}{r.cpa !== null && ` · 1명당 ${won(r.cpa)}`}
            </span>}
          </th>
          <td className="hidden w-1/4 md:table-cell">
            <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: (d.visitors ? r.visitors * 100 / d.visitors : 0) + "%" }} />
            </div>
          </td>
          <td>{people(r.visitors)}</td>
          <td className="font-semibold">{people(r.signups)}</td>
          <td className="text-muted-foreground">{(d.measured.visits && share(r.signups, r.visitors)) || "—"}</td>
          <td className="hidden sm:table-cell">{r.source === "tiktok_ad" && r.spend === null ? "미수집" : won(r.spend)}</td>
          <td className="hidden font-semibold sm:table-cell">{won(r.cpa)}</td>
        </tr>)}</tbody>
      </table>}
      <div className="space-y-0.5 text-xs leading-5 break-keep text-muted-foreground [&>p]:last:pb-2 [&>p]:first:pt-2">
        {linked !== d.ads.signups && <p>광고비의 1명당 금액은 광고를 보고 들어온 날 기준 가입 {people(d.ads.signups)}으로 나눠요. 표의 가입은 가입한 날 기준이에요.</p>}
        {uncounted(d) && <p>틱톡 광고비는 아직 받지 못해 전체 광고비에 없어요.</p>}
      </div>
    </div>
  </section>;
}

export function AnalyticsSummary({ d, states }: { d: Summary; states: SyncState[] }) {
  return <>
    <Headline d={d} states={states} />
    <Steps d={d} />
    <Sources d={d} />
    <SummaryDaily key={d.period + d.end} daily={d.daily} capped={d.daily.length > 0 && d.daily.at(-1)!.day > d.from} />
    <details className="group rounded-2xl border bg-card px-4 text-sm sm:px-5">
      <summary className="flex cursor-pointer list-none items-center justify-between py-3 font-semibold">
        숫자 기준 <ChevronDown aria-hidden className="size-4 text-muted-foreground group-open:rotate-180" />
      </summary>
      <ul className="list-disc space-y-1.5 border-t py-4 pl-5 text-[13px] leading-relaxed break-keep text-muted-foreground">
        <li><b className="text-foreground">방문자</b>는 기간 안에 들어온 브라우저 수예요. 여러 번 와도 한 번만 세고, 기기나 앱이 다르면 따로 세요. 날짜별 방문자를 더하면 기간 방문자보다 많을 수 있어요. 틱톡 광고를 대신 실은 다른 앱(제휴 앱)에서 온 방문은 빼요. 대부분 아무것도 누르지 않고 몇 초 만에 닫혔어요.</li>
        <li><b className="text-foreground">가입</b>은 새로 만든 계정 수예요. 관리자·시험·심사 계정과 클로즈베타 제작자는 빼요. 대시보드, 광고비·가입의 전체 가입과 같은 수예요.</li>
        <li><b className="text-foreground">매출</b>은 실제 결제에서 환불을 뺀 금액이에요. 시험 결제는 빼요.</li>
        <li><b className="text-foreground">광고로 온 가입</b>은 광고를 보고 들어와 24시간 안에 가입한 계정이에요. 광고비·가입의 광고 연결 가입과 같은 수예요.</li>
        <li><b className="text-foreground">들어온 곳</b>은 링크 표식을 먼저 보고, 없으면 바로 전에 있던 사이트로 정해요. 방문자와 가입 모두 한 곳에만 넣어요.</li>
        <li>30명보다 적은 수로는 비율을 내지 않아요. 단계별 원인은 <AdminLink prefetch={false} href="/admin/analytics/weekly" className="text-primary hover:underline">상세 분석</AdminLink>에서 봐요.</li>
      </ul>
    </details>
  </>;
}
