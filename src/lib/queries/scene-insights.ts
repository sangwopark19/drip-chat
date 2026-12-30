import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { analyticsScope } from "@/lib/analytics/audience";
import { BROWSER_SWITCH } from "@/lib/ad-home";
import { REAL_ORDER_PROVIDERS, TEST_ORDER_PROVIDERS } from "@/lib/payment-types";
import { kstDay, shiftDay } from "@/lib/points";
import type { ShareScene } from "@/lib/scene-share";

type Totals = {
  scene: string | null;
  arrivals: number;
  accounts: number;
  newcomers: number;
  active: number;
  joinedActive: number;
  five: number;
  returning: number;
  charged: number;
  paid: number;
  shares: number;
};

/** 단일 이벤트나 소수 집단을 차이로 추측하기 어렵게 고정된 기간·구간만 내보낸다. */
function range(value: number, population?: number) {
  if (value < 5 || (population !== undefined && population - value < 5)) return "—";
  const low = Math.floor(value / 5) * 5;
  return `${low.toLocaleString("ko-KR")}~${(low + 4).toLocaleString("ko-KR")}`;
}

export function insightRows(rows: Totals[], scenes: Pick<ShareScene, "key" | "title">[]) {
  const total = rows.find(row => row.scene === null);
  if (!total || total.arrivals < 10) return [];
  // 장면별로 충분하지 않으면 전체만 제공한다. 전체와 일부를 함께 보여 차감할 수 없도록 한다.
  const details = rows.filter(row => row.scene !== null);
  const visible = details.length > 1 && details.every(r => r.arrivals >= 10) ? details : [total];
  return visible.map(r => ({
    label: r.scene === null ? "작품 전체" : scenes.find(s => s.key === r.scene)?.title ?? "기타 경로",
    arrivals: range(r.arrivals), shares: range(r.shares),
    newcomers: range(r.newcomers), active: range(r.active),
    joinedActive: range(r.joinedActive), five: range(r.five),
    returning: range(r.returning, r.active), charged: range(r.charged, r.accounts), paid: range(r.paid, r.accounts),
  }));
}

/** 제작자 본인에게만. 계정과 연결된 첫 작품 진입으로 고정하고, 다른 작품에서 발생한 주문·소비는 제외한다. */
export async function sceneInsights(id: string, owner: string, scenes: Pick<ShareScene, "key" | "title">[], now = new Date()) {
  const day = kstDay(now);
  const monday = shiftDay(day, -((new Date(day).getUTCDay() + 6) % 7));
  const from = shiftDay(monday, -28);
  const since = sql`${from + "T00:00:00+09:00"}::timestamptz`;
  const end = sql`${monday + "T00:00:00+09:00"}::timestamptz`;
  const path = "/character/" + id;
  const keys = sql.join(scenes.length ? scenes.map(s => sql`${s.key}`) : [sql`null`], sql`,`);
  const real = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);
  const tests = sql.join(TEST_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);
  const result: unknown = await db.execute(sql`
    with ${analyticsScope({ readers: true })},
    work as (
      select id from characters where id = ${id} and creator_id = ${owner} and not is_adult and status = 'published'
        and visibility = 'public' and moderation = 'ok' and review_status = 'approved'
    ), incoming as (
      select s.id, s.user_id, s.visitor_id, s.started_at, u.created_at as joined,
        case when s.utm_campaign = 'scene_share' and s.utm_content ~ '^(own|cross|home|card|link)-[0-9a-f]{10}$'
          and right(s.utm_content, 10) in (${keys}) then right(s.utm_content, 10) else '' end as scene
      from report_sessions s left join "user" u on u.id = s.user_id
      where exists (select 1 from work) and s.consent and s.visitor_id is not null and s.user_id is distinct from ${owner}
        and s.started_at >= ${since} and s.started_at < ${end}
        and (s.landing_path = ${path} or (s.landing_path in ('/login','/signup') and s.utm_term = ${BROWSER_SWITCH}
          and s.utm_campaign = 'scene_share' and right(s.utm_content, 10) in (${keys})
          and u.signup_ref = 'w-' || right(s.utm_content, 10) || '-' || split_part(s.utm_content, '-', 1)))
    ), first_visit as (
      select distinct on (user_id) user_id, started_at, scene,
        joined >= started_at and joined < least(started_at + interval '24 hours', ${end}) as newcomer
      from incoming where user_id is not null order by user_id, started_at, id
    ), replies as (
      select f.user_id, m.room_id, (m.created_at at time zone 'Asia/Seoul')::date as day, m.created_at
      from first_visit f join chat_rooms r on not r.admin_test and r.user_id = f.user_id and r.character_id = ${id}
      join messages m on m.room_id = r.id and m.reader_submit is true and m.role = 'assistant'
      where m.created_at >= greatest(f.started_at, r.created_at) and m.created_at < ${end}
    ), first_room as (
      select distinct on (user_id) user_id, room_id, day from replies order by user_id, created_at, room_id
    ), activity as (
      select f.user_id, count(*) as replies, bool_or(r.day = f.day + 1) as returned
      from first_room f join replies r using (user_id, room_id) group by f.user_id
    ), members as (
      select f.*, a.replies, a.returned,
        exists(select 1 from orders o join chat_rooms r on not r.admin_test and r.id = o.room_id and r.user_id = o.user_id and r.character_id = ${id}
          where o.user_id = f.user_id and o.kind = 'charge' and o.status = 'paid' and not o.auto
            and o.provider in (${real}) and o.amount > o.refunded_amount and o.created_at >= f.started_at and o.paid_at < ${end}) as charged,
        exists(select 1 from ai_usage u where not u.admin_test and u.user_id = f.user_id and u.character_id = ${id}
          and u.ok and u.kind in ('chat','regenerate') and u.paid_drips > 0 and u.created_at >= f.started_at and u.created_at < ${end}
          and exists(select 1 from orders o where o.user_id = u.user_id and o.kind = 'charge' and o.status = 'paid'
            and o.provider in (${real}) and o.amount > o.refunded_amount and o.paid_at <= u.created_at)
          and not exists(select 1 from orders o where o.user_id = u.user_id and o.provider in (${tests}) and o.paid_at <= u.created_at)) as paid
      from first_visit f left join activity a using(user_id)
    ), totals as (
      select scene, count(*)::int as accounts, count(*) filter(where newcomer)::int as newcomers,
        count(replies)::int as active, count(replies) filter(where newcomer)::int as "joinedActive",
        count(*) filter(where replies >= 5)::int as five, count(*) filter(where returned)::int as returning,
        count(*) filter(where charged)::int as charged, count(*) filter(where paid)::int as paid
      from members group by grouping sets ((), (scene))
    ), visits as (
      select scene, count(distinct visitor_id)::int as arrivals from incoming group by grouping sets ((), (scene))
    ), shares as (
      select e.props->>'scene' as scene, count(*)::int as n from report_events e where e.type = 'event'
        and e.name = 'scene_shared' and e.path = ${path} and e.created_at >= ${since} and e.created_at < ${end}
        and e.props->>'scene' in (${keys}) group by grouping sets ((), (e.props->>'scene'))
    )
    select v.scene, v.arrivals, coalesce(t.accounts,0) as accounts, coalesce(t.newcomers,0) as newcomers,
      coalesce(t.active,0) as active, coalesce(t."joinedActive",0) as "joinedActive", coalesce(t.five,0) as five,
      coalesce(t.returning,0) as returning, coalesce(t.charged,0) as charged, coalesce(t.paid,0) as paid, coalesce(s.n,0) as shares
    from visits v left join totals t on v.scene is not distinct from t.scene
      left join shares s on v.scene is not distinct from s.scene order by v.arrivals desc
  `);
  const totals: Totals[] = Array.isArray(result) ? result : (result as { rows: Totals[] }).rows;
  return { from, until: shiftDay(monday, -1), rows: insightRows(totals, scenes) };
}
