import "server-only";
import { and, gte, lte, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { adDailyCosts } from "@/db/schema";
import { analyticsScope } from "@/lib/analytics/audience";
import { BROWSER_SWITCH, TIKTOK_ONLY_SWITCH } from "@/lib/ad-home";
import { creativeKeys, type Creative } from "@/lib/ads/creatives";
import { AD_WORK } from "@/lib/guest/scenes";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { registeredCreative } from "./ad-conversions";

export type CreativeCounts = {
  creative: Creative;
  visitors: number; entries: number; started: number; completed: number;
  joined: number; resumed: number; converted: number;
  signups: number; firstPayers: number; payers: number; revenue: number;
  visitDays: string[];
};

export type CreativeReport = CreativeCounts & { costs: Record<string, number>; originals: Record<string, number | null>; fixedDays: string[] };

// 0053의 실제 승격 전에는 상세 페이지였으므로 기존 방문은 광고비·매출에는 넣되 체험 이탈률에서 뺀다.
export const TRIAL_LAUNCH = "2026-12-21T17:02:22+09:00";

/**
 * 청구와 가입의 최종 유료 방문은 전체 매체에서 먼저 고른다. 이후에만 등록 소재별로 나눈다.
 * 체험 유입은 같은 브라우저를 단계당 한 번만, 전체 가입·결제는 계정과 주문으로 센다.
 * 외부 인증 화면은 새 광고 방문이 아니다. 이관이 확인되면 원래 방문과 계정을 연결한다.
 */
export async function creativeFunnel(since: Date, from: string, today: string): Promise<CreativeReport[]> {
  await connection();
  const providers = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);
  const [costs, result] = await Promise.all([
    db.select()
      .from(adDailyCosts).where(and(gte(adDailyCosts.day, from), lte(adDailyCosts.day, today))),
    db.execute(sql`
      with ${analyticsScope()}, visits as (
        select s.id, s.started_at, s.visitor_id, s.user_id,
          case when s.landing_path = ${"/character/" + AD_WORK} and (${registeredCreative()}) then s.utm_content end as creative
        from report_sessions s
        where s.started_at between ${since.toISOString()}::timestamptz and now()
          and s.consent and s.visitor_id is not null and s.utm_medium = 'paid_social'
          and s.utm_source <> '' and s.utm_campaign <> ''
          and not (s.landing_path in ('/login','/signup') and
            (s.utm_term = ${BROWSER_SWITCH} or s.utm_content in (${BROWSER_SWITCH}, ${TIKTOK_ONLY_SWITCH})))
          and not exists (select 1 from ad_guest_trials t join internal_users i on i.id = t.user_id where t.session_id = s.id)
      ), linked as (
        select id, user_id from visits where user_id is not null
        union
        select t.session_id, t.user_id from ad_guest_trials t join visits v on v.id = t.session_id
        where t.user_id is not null
      ), touches as (
        select v.id, v.creative, v.started_at, u.id as uid, u.created_at as joined_at
        from linked l join visits v on v.id = l.id join "user" u on u.id = l.user_id
        where u.role = 'user'
      ), acquired as (
        select distinct on (uid) * from touches
        where joined_at >= started_at and joined_at < started_at + interval '24 hours'
        order by uid, started_at desc, id desc
      ), payments as (
        select o.id, o.user_id, o.paid_at, o.amount - o.refunded_amount as net,
          row_number() over(partition by o.user_id order by o.paid_at, o.id) as seq
        from orders o where o.user_id in (select uid from touches)
          and o.kind = 'charge' and o.status = 'paid' and not o.auto
          and o.paid_at is not null and o.provider in (${providers}) and o.amount > o.refunded_amount
      ), attributed as (
        select distinct on (p.id) t.id as visit_id, t.creative, p.user_id, p.net, p.seq, p.paid_at
        from payments p join touches t on p.user_id = t.uid
        where p.paid_at >= t.started_at and p.paid_at < t.started_at + interval '24 hours'
        order by p.id, t.started_at desc, t.id desc
      ), totals as (
        select creative, count(distinct user_id)::int payers, sum(net)::float8 revenue
        from attributed group by creative
      ), members as (
        select a.creative, count(*)::int signups, count(p.user_id)::int as first_payers
        from acquired a left join attributed p on p.visit_id = a.id and p.user_id = a.uid and p.seq = 1
        group by a.creative
      ), recorded as (
        -- 서버 연결 표 도입 전에 수집한 두 이벤트. 한 방문의 순서가 맞을 때만 보완하며 방 이관은 추정하지 않는다.
        select e.session_id, min(e.created_at) filter(where name = 'guest_first_reply') as first_at,
          max(e.created_at) filter(where name = 'guest_signup_prompt') as fifth_at
        from visits v join analytics_events e on e.session_id = v.id
        where v.creative is not null and e.type = 'event' and e.path = ${"/character/" + AD_WORK}
          and e.name in ('guest_first_reply', 'guest_signup_prompt')
          and not exists(select 1 from ad_guest_trials t where t.session_id = v.id)
        group by e.session_id
      ), trials as (
        select session_id, first_at, completed_at, user_id, room_id, imported_through from ad_guest_trials
        union all
        select session_id, first_at, case when fifth_at >= first_at then fifth_at end, null, null, null
        from recorded where first_at is not null
      ), progress as (
        select v.id, v.visitor_id, v.creative, v.started_at,
          t.first_at, t.completed_at, a.uid, r.sent_at, p.paid_at
        from visits v
        left join trials t on t.session_id = v.id and v.started_at >= ${TRIAL_LAUNCH}::timestamptz
        left join acquired a on a.id = v.id and a.uid = coalesce(t.user_id, v.user_id)
          and a.joined_at >= t.completed_at
        left join lateral (
          select m.created_at as sent_at from messages m
          where t.user_id = a.uid and m.room_id = t.room_id and m.role = 'user'
            and m.created_at > t.imported_through and m.created_at < a.joined_at + interval '24 hours'
          order by m.created_at limit 1
        ) r on true
        left join attributed p on p.visit_id = v.id and p.user_id = a.uid and p.seq = 1 and p.paid_at >= r.sent_at
        where v.creative is not null
      ), stages as (
        select creative, count(distinct visitor_id)::int visitors,
          count(distinct visitor_id) filter(where started_at >= ${TRIAL_LAUNCH}::timestamptz)::int entries,
          count(distinct visitor_id) filter(where first_at is not null)::int started,
          count(distinct visitor_id) filter(where completed_at is not null)::int completed,
          count(distinct visitor_id) filter(where uid is not null)::int joined,
          count(distinct visitor_id) filter(where sent_at is not null)::int resumed,
          count(distinct visitor_id) filter(where paid_at is not null)::int converted,
          array_agg(distinct to_char(started_at at time zone 'Asia/Seoul', 'YYYY-MM-DD')) as "visitDays"
        from progress group by creative
      )
      select s.*, coalesce(m.signups, 0) signups, coalesce(m.first_payers, 0) as "firstPayers",
        coalesce(t.payers, 0) payers, coalesce(t.revenue, 0) revenue
      from stages s left join totals t using (creative) left join members m using (creative)
    `),
  ]);
  const rows = (Array.isArray(result) ? result : (result as { rows: CreativeCounts[] }).rows) as CreativeCounts[];
  return creativeKeys.map(creative => {
    const row = rows.find(r => r.creative === creative);
    const spend = costs.filter(c => c.creative === creative);
    return {
      ...(row ?? { creative, visitors: 0, entries: 0, started: 0, completed: 0, joined: 0,
        resumed: 0, converted: 0, signups: 0, firstPayers: 0, payers: 0, revenue: 0, visitDays: [] }),
      originals: Object.fromEntries(spend.map(c => [c.day, c.reportedAmount])),
      fixedDays: spend.filter(c => c.fixed).map(c => c.day),
      costs: Object.fromEntries(spend.map(c => [c.day, c.amount])),
    };
  });
}
