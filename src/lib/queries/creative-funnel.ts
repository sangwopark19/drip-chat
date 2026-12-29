import "server-only";
import { and, gte, lte, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { adDailyCosts } from "@/db/schema";
import { creativeKeys, type Creative } from "@/lib/ads/creatives";
import { AD_WORK } from "@/lib/guest/scenes";
import { adAttribution } from "./ad-attribution";

export type CreativeCounts = {
  creative: Creative;
  visitors: number; entries: number; started: number; completed: number;
  joined: number; earlyJoined: number; resumed: number; converted: number; paidAfterResume: number;
  signups: number; firstPayers: number; firstCharges: number; payers: number; revenue: number;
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
export async function creativeFunnel(since: Date, from: string, today: string,
  savedCosts?: (typeof adDailyCosts.$inferSelect)[]): Promise<CreativeReport[]> {
  await connection();
  const [costs, result] = await Promise.all([
    savedCosts ?? db.select()
      .from(adDailyCosts).where(and(gte(adDailyCosts.day, from), lte(adDailyCosts.day, today))),
    db.execute(sql`
      with ${adAttribution(since)}, landings as (
        select * from visits where creative <> '' and landing_path = ${"/character/" + AD_WORK}
      ), totals as (
        select creative, count(distinct user_id)::int payers, sum(net)::float8 revenue,
          count(*) filter(where seq = 1)::int first_charges
        from attributed group by creative
      ), members as (
        -- 같은 소재의 작품을 다시 열어도 한 계정의 첫 주문은 한 번만 반영한다.
        select a.creative, count(*)::int signups, count(p.user_id)::int as first_payers
        from acquired a left join attributed p on p.creative = a.creative and p.user_id = a.uid and p.seq = 1
        group by a.creative
      ), recorded as (
        -- 서버 연결 표 도입 전에 수집한 두 이벤트. 한 방문의 순서가 맞을 때만 보완하며 방 이관은 추정하지 않는다.
        select e.session_id, min(e.created_at) filter(where name = 'guest_first_reply') as first_at,
          max(e.created_at) filter(where name = 'guest_signup_prompt') as fifth_at
        from landings v join analytics_events e on e.session_id = v.id
        where e.type = 'event' and e.path = ${"/character/" + AD_WORK}
          and e.name in ('guest_first_reply', 'guest_signup_prompt')
          and not exists(select 1 from ad_guest_trials t where t.session_id = v.id)
        group by e.session_id
      ), trials as (
        select session_id, first_at, completed_at, user_id, room_id, imported_through from ad_guest_trials
        union all
        select session_id, first_at, case when fifth_at >= first_at then fifth_at end, null, null, null
        from recorded where first_at is not null
      ), trial_visits as (
        select v.id, v.visitor_id, v.creative, v.started_at, t.first_at, t.completed_at, t.room_id,
          t.imported_through, t.user_id as transferred,
          case when v.user_id is null or t.user_id is null or v.user_id = t.user_id
            then coalesce(t.user_id, v.user_id) end as uid
        from landings v left join trials t on t.session_id = v.id and v.started_at >= ${TRIAL_LAUNCH}::timestamptz
      ), trial_members as (
        -- 여러 방문으로 이어진 같은 소재의 가입은 이관이 확인된 체험을 우선한다.
        select distinct on (a.uid) v.*, a.joined_at
        from trial_visits v join acquired a on v.uid = a.uid and v.creative = a.creative
        where a.joined_at >= v.first_at and a.joined_at < v.started_at + interval '24 hours'
        order by a.uid, (v.transferred is not null) desc, v.first_at desc, v.id desc
      ), progress as (
        select t.visitor_id, t.creative, t.joined_at, t.completed_at, r.sent_at, p.paid_at
        from trial_members t
        left join lateral (
          select m.created_at as sent_at from messages m
          where m.room_id = t.room_id and m.role = 'user'
            and m.created_at > t.imported_through and m.created_at >= t.joined_at
            and m.created_at < t.joined_at + interval '24 hours'
          order by m.created_at limit 1
        ) r on true
        left join attributed p on p.creative = t.creative and p.user_id = t.uid and p.seq = 1
      ), signups_by_browser as (
        -- 브라우저가 여러 번 가입한 경우 완료 후 가입이 하나라도 있으면 완료 쪽에서만 센다.
        select creative, visitor_id, bool_or(completed_at <= joined_at) is not true as early,
          bool_or(sent_at is not null) as resumed, bool_or(paid_at is not null) as paid,
          bool_or(paid_at >= sent_at) as paid_after_resume
        from progress group by creative, visitor_id
      ), joined as (
        select creative, count(*)::int as joined, count(*) filter(where early)::int as early_joined,
          count(*) filter(where resumed)::int as resumed, count(*) filter(where paid)::int as converted,
          count(*) filter(where paid_after_resume)::int as paid_after_resume
        from signups_by_browser group by creative
      ), stages as (
        select creative, count(distinct visitor_id)::int visitors,
          count(distinct visitor_id) filter(where started_at >= ${TRIAL_LAUNCH}::timestamptz)::int entries,
          count(distinct visitor_id) filter(where first_at is not null)::int started,
          count(distinct visitor_id) filter(where completed_at is not null)::int completed,
          array_agg(distinct to_char(started_at at time zone 'Asia/Seoul', 'YYYY-MM-DD')) as "visitDays"
        from trial_visits group by creative
      )
      select s.*, coalesce(j.joined, 0) joined, coalesce(j.early_joined, 0) as "earlyJoined",
        coalesce(j.resumed, 0) resumed, coalesce(j.converted, 0) converted, coalesce(j.paid_after_resume, 0) as "paidAfterResume",
        coalesce(m.signups, 0) signups, coalesce(m.first_payers, 0) as "firstPayers",
        coalesce(t.first_charges, 0) as "firstCharges", coalesce(t.payers, 0) payers, coalesce(t.revenue, 0) revenue
      from stages s left join joined j using (creative) left join totals t using (creative) left join members m using (creative)
    `),
  ]);
  const rows = (Array.isArray(result) ? result : (result as { rows: CreativeCounts[] }).rows) as CreativeCounts[];
  return creativeKeys.map(creative => {
    const row = rows.find(r => r.creative === creative);
    const spend = costs.filter(c => c.creative === creative);
    return {
      ...(row ?? { creative, visitors: 0, entries: 0, started: 0, completed: 0, joined: 0,
        earlyJoined: 0, resumed: 0, converted: 0, paidAfterResume: 0, signups: 0, firstPayers: 0, firstCharges: 0, payers: 0, revenue: 0, visitDays: [] }),
      originals: Object.fromEntries(spend.map(c => [c.day, c.reportedAmount])),
      fixedDays: spend.filter(c => c.fixed).map(c => c.day),
      costs: Object.fromEntries(spend.map(c => [c.day, c.amount])),
    };
  });
}
