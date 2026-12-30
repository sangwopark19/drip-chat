import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import type { Creative } from "@/lib/ads/creatives";
import { channelOf } from "@/lib/ads/spend";
import { analyticsScope, reportMembers } from "@/lib/analytics/audience";
import { affiliateVisit, isAd, visitSource, type Source } from "@/lib/analytics/source";
import { summaryRange, TRIAL_SINCE, VISITS_SINCE, type SummaryPeriod } from "@/lib/analytics/summary";
import { AD_WORK } from "@/lib/guest/scenes";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { shiftDay } from "@/lib/points";
import { adAcquisition, unitSpend } from "./ad-acquisition";
import { authLanding, communityVisit, externalTrialVisit, registeredCreative } from "./ad-attribution";
import { shareReport } from "./share-report";

/*
 * 한눈에 보기. 방문·가입·결제·광고비를 한 기간, 한 기준으로 센다.
 * - 방문자: 독자 전환의 '방문'과 같은 고유 브라우저. 출처는 브라우저마다 한 곳만 고른다. 틱톡 제휴 앱 방문은 빼고 따로 센다.
 * - 가입: reportMembers. 광고비·가입의 '전체 가입', 대시보드의 가입과 같다.
 * - 광고비와 광고로 온 가입 1명당 비용: 광고비·가입의 '광고 연결 가입' 값을 그대로 쓴다.
 * - 매출: 대시보드와 같은 실결제 순액. 회원을 거르지 않는다.
 * 호출하는 서버 화면에서 requireAdmin()을 먼저 수행한다.
 */

const DAILY_ROWS = 30;
const at = (day: string) => sql`${day + "T00:00:00+09:00"}::timestamptz`;
const dayOf = (time: SQL) => sql`to_char(${time} at time zone 'Asia/Seoul','YYYY-MM-DD')`;
const providers = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);

/** affiliate: 틱톡 제휴 앱으로만 들어와 방문자에서 뺀 브라우저 */
type Totals = { visitors: number; affiliate: number; trials: number; signups: number; chatted: number };
/** fresh: 결제 회원 가운데 이 기간에 가입한 사람. outside: 제작자·관리자처럼 가입 수에 넣지 않는 계정의 결제액. */
type Money = { buyers: number; orders: number; revenue: number; fresh: number; outside: number };
type Row = {
  now: Totals; before: Pick<Totals, "visitors" | "signups"> & { revenue: number };
  money: Money; sources: { source: Source; visitors: number; signups: number }[];
  daily: { day: string; visitors: number; trials: number; signups: number; revenue: number }[];
  first: string | null;
};

const read = shareReport(async (start: string | null, end: string, days: number | null) => {
  const since = start ? at(start) : sql`'-infinity'::timestamptz`;
  const until = sql`least(now(), ${at(shiftDay(end, 1))})`;
  const back = sql`${`${days ?? 0} days`}::interval`;
  const floor = days ? sql`(${since} - ${back})` : since;
  /** 0: 고른 기간, 1: 같은 길이의 직전 기간. 직전 기간도 지금과 같은 시각에서 끊는다. */
  const span = (time: SQL) => days
    ? sql`case when ${time} >= ${since} then 0 when ${time} >= ${floor} and ${time} < ${until} - ${back} then 1 end` : sql`0`;
  const result = await db.execute(sql`
    with ${analyticsScope({ readers: true })}, ${reportMembers()}, visits as materialized (
      select s.id, s.visitor_id, s.user_id, s.started_at, ${span(sql`s.started_at`)} as span, ${visitSource} as source, ${authLanding} as auth_entry, ${affiliateVisit} as affiliate,
        -- 광고 연결 가입(ad-attribution.ts)과 같은 조건의 방문
        s.utm_medium = 'paid_social' and s.utm_source <> '' and s.utm_campaign <> '' as paid,
        s.landing_path = ${"/character/" + AD_WORK} and ((s.utm_medium = 'paid_social' and (${registeredCreative()})) or ${communityVisit}) as trial_entry
      from report_sessions s
      where s.started_at >= ${floor} - interval '24 hours' and s.started_at < ${until}
        and s.consent and s.visitor_id is not null and ${externalTrialVisit}
    ), landed as (
      -- 여러 번 온 브라우저는 출처를 아는 첫 방문 한 곳에만 넣어 합계가 방문자 수와 같다.
      select distinct on (visitor_id) visitor_id, source from visits where span = 0 and not affiliate
      order by visitor_id, source = 'direct', auth_entry, started_at, id
    ), sent as (
      select distinct v.visitor_id, ${dayOf(sql`v.started_at`)} as day,
        ${dayOf(sql`e.created_at`)} = ${dayOf(sql`v.started_at`)} as same_day from visits v
      join analytics_events e on e.session_id = v.id and e.type = 'event' and e.name = 'guest_first_send'
        and e.created_at < ${until} where v.span = 0 and not v.affiliate
    ), linked as (
      select id, user_id from visits where user_id is not null
      union select v.id, t.user_id from visits v join ad_guest_trials t on t.session_id = v.id
      where v.trial_entry and t.user_id is not null and (v.user_id is null or v.user_id = t.user_id)
    ), joined as (
      -- 가입 전 24시간의 방문 한 곳. 광고 방문을 먼저 골라 광고비·가입의 연결 결과와 맞춘다.
      select distinct on (u.id) u.id, u.created_at, ${span(sql`u.created_at`)} as span, coalesce(v.source, 'direct') as source
      from members u left join (select l.user_id as uid, v.* from linked l join visits v on v.id = l.id) v
        on v.uid = u.id and v.started_at <= u.created_at and v.started_at > u.created_at - interval '24 hours'
      where u.created_at >= ${floor} and u.created_at < ${until}
      order by u.id, v.paid desc nulls last, v.source = 'direct', v.auth_entry, v.started_at desc, v.id desc
    ), payments as (
      select o.id, o.user_id, o.paid_at, o.amount - o.refunded_amount as net, ${span(sql`o.paid_at`)} as span from orders o
      where o.status = 'paid' and o.provider in (${providers}) and o.amount > o.refunded_amount
        and o.paid_at >= ${floor} and o.paid_at < ${until}
    ), days as (
      -- 하루만 골랐을 때와 같은 수. 자정을 넘겨 보낸 체험은 어느 날에도 넣지 않는다.
      select day, sum(visitors)::int as visitors, sum(trials)::int as trials, sum(signups)::int as signups, sum(revenue)::float8 as revenue from (
        select ${dayOf(sql`started_at`)} as day, count(distinct visitor_id) as visitors, 0 as trials, 0 as signups, 0 as revenue
          from visits where span = 0 and not affiliate group by 1
        union all select day, 0, count(*), 0, 0 from sent where same_day group by 1
        union all select ${dayOf(sql`created_at`)}, 0, 0, count(*), 0 from joined where span = 0 group by 1
        union all select ${dayOf(sql`paid_at`)}, 0, 0, 0, sum(net) from payments where span = 0 group by 1
      ) d group by day
    )
    select json_build_object(
      'now', json_build_object(
        'visitors', (select count(*) from landed),
        'affiliate', (select count(distinct visitor_id) from visits where span = 0 and affiliate and visitor_id not in (select visitor_id from landed)),
        'trials', (select count(distinct visitor_id) from sent),
        'signups', (select count(*) from joined where span = 0),
        -- 이관한 체험 답변은 ai_usage에 회원이 없어 들어오지 않는다.
        'chatted', (select count(*) from joined j where j.span = 0 and exists(select 1 from ai_usage a
          where a.user_id = j.id and not a.admin_test and a.kind = 'chat' and a.ok and a.room_id is not null and a.created_at < ${until}))),
      'before', json_build_object(
        'visitors', (select count(distinct visitor_id) from visits where span = 1 and not affiliate),
        'signups', (select count(*) from joined where span = 1),
        'revenue', (select coalesce(sum(net), 0)::float8 from payments where span = 1)),
      'money', (select json_build_object('buyers', count(distinct p.user_id), 'orders', count(*), 'revenue', coalesce(sum(p.net), 0)::float8,
          'fresh', count(distinct j.id), 'outside', coalesce(sum(p.net) filter(where m.id is null), 0)::float8)
        from payments p left join joined j on j.id = p.user_id and j.span = 0 left join members m on m.id = p.user_id where p.span = 0),
      'sources', (select coalesce(json_agg(r), '[]') from (
        select source, sum(visitors)::int as visitors, sum(signups)::int as signups from (
          select source, count(*) as visitors, 0 as signups from landed group by 1
          union all select source, 0, count(*) from joined where span = 0 group by 1
        ) x group by 1 order by 2 desc, 3 desc, 1) r),
      'daily', (select coalesce(json_agg(days order by day desc), '[]') from days),
      'first', (select min(day) from days)
    ) as data
  `);
  type Result = { data: Row };
  const [row] = (Array.isArray(result) ? result : (result as { rows: Result[] }).rows) as Result[];
  return row.data;
});

export async function analyticsSummary(period: SummaryPeriod, now = new Date()) {
  await connection();
  const { start, end, days, previous } = summaryRange(period, now);
  const [row, { report, costs }] = await Promise.all([read(start, end, days), adAcquisition(start, end)]);
  const { total } = report;
  const from = start ?? [row.first, report.last && report.first].reduce<string>((min, day) => day && day < min ? day : min, end);

  const tiktok = costs.filter(c => channelOf(c.creative as Creative) === "tiktok");
  const spend: Partial<Record<Source, { amount: number | null; cpa: number | null }>> = {
    youtube_ad: { amount: report.youtube.spend, cpa: report.youtube.cpa },
    meta_ad: { amount: report.meta.spend, cpa: report.meta.cpa },
    tiktok_ad: { amount: tiktok.length ? tiktok.reduce((n, c) => n + c.amount, 0) : null, cpa: null },
  };
  // 집행했지만 아무도 오지 않은 매체도 돈은 썼으므로 표에 남긴다.
  const missing = (Object.keys(spend) as Source[]).filter(key => spend[key]?.amount && !row.sources.some(r => r.source === key));
  const sources = [...row.sources, ...missing.map(source => ({ source, visitors: 0, signups: 0 }))]
    .map(r => ({ ...r, ad: isAd(r.source), spend: spend[r.source]?.amount ?? null, cpa: spend[r.source]?.cpa ?? null }));

  const byDay = new Map(row.daily.map(r => [r.day, r]));
  const costOf = new Map(report.daily.map(r => [r.day, r.total]));
  const daily = [];
  for (let day = end; day >= from && daily.length < DAILY_ROWS; day = shiftDay(day, -1)) {
    const r = byDay.get(day), cost = costOf.get(day);
    daily.push({
      day, visitors: r?.visitors ?? 0, signups: r?.signups ?? 0, revenue: r?.revenue ?? 0,
      trials: day < TRIAL_SINCE ? null : r?.trials ?? 0, spend: cost?.spend ?? null, incomplete: cost?.incomplete ?? false,
    });
  }

  return {
    period, from, end, ...row.now, money: row.money, sources, daily,
    /** 견줄 수 있는 값만 채운다. 방문은 측정 방식이 같은 기간끼리만 비교한다. */
    before: previous ? { ...row.before, visitors: previous < VISITS_SINCE ? null : row.before.visitors } : null,
    ads: {
      spend: total.spend, signups: total.signups, cpa: total.cpa, incomplete: total.incomplete, last: report.last,
      /** 광고로 오지 않은 회원까지 모두 넣어 나눈 값 */
      overall: unitSpend(total, row.now.signups),
    },
    /** 고른 기간 전체를 같은 방식으로 쟀는지. 아니면 비율을 만들지 않는다. */
    measured: { visits: from >= VISITS_SINCE, trials: from >= TRIAL_SINCE },
  };
}
export type Summary = Awaited<ReturnType<typeof analyticsSummary>>;
