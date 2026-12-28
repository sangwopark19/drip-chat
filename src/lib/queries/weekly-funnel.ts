import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { analyticsScope } from "@/lib/analytics/audience";
import { GUEST_LIMIT } from "@/lib/guest/scenes";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { kstDay } from "@/lib/points";
import { FOLLOW_DAYS, recentWeeks, type Cell, type StepKey, type Week } from "@/lib/weekly-steps";

/*
 * 주별 고유 인원과 다음 단계로 이어진 인원. 날짜는 한국 시간 월요일부터 일요일까지다.
 * 가입 전은 방문 브라우저, 가입 뒤는 회원 계정을 세며 인증이나 서버의 체험 이관 기록으로만 둘을 연결한다.
 */

async function rows<T>(query: SQL): Promise<T[]> {
  const result: unknown = await db.execute(query);
  return Array.isArray(result) ? result : (result as { rows: T[] }).rows;
}

const time = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const providers = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);
const weekOf = (at: SQL) => sql`to_char(date_trunc('week', ${at} at time zone 'Asia/Seoul'), 'YYYY-MM-DD')`;

/**
 * 관찰 대상에서 관리자·지정 계정·심사 계정·수집기(analyticsScope)에 더해 제작자를 뺀다.
 * 작품을 가졌거나 제작자로 선정된 계정과, 그 계정으로 인증한 적 있는 브라우저다.
 */
function audience(since: Date, until: Date) {
  return sql`
    ${analyticsScope({ readers: true })},
    makers as (
      select creator_id as id from characters
      union select id from "user" where founding_status <> ''
      union select granted_user_id from beta_creator_recipients where granted_user_id is not null
    ), readers as (
      select u.id, u.created_at from "user" u where u.role = 'user'
        and not exists(select 1 from internal_users i where i.id = u.id)
        and not exists(select 1 from makers m where m.id = u.id)
    ), maker_visitors as (
      select distinct s.visitor_id from analytics_sessions s join makers m on m.id = s.user_id where s.visitor_id is not null
    ), seen as (
      -- 자정을 넘겨 이어진 방문의 행동도 찾도록 하루 앞서 시작한 방문까지 읽는다.
      select s.id, s.visitor_id, s.user_id, s.started_at from report_sessions s
      where s.started_at >= ${time(since)} - interval '1 day' and s.started_at < ${time(until)}
        and s.consent and s.visitor_id is not null
        and not exists(select 1 from maker_visitors m where m.visitor_id = s.visitor_id)
        and not exists(select 1 from ad_guest_trials t where t.session_id = s.id
          and (t.user_id in (select id from internal_users) or t.user_id in (select id from makers)))
    ), actions as (
      select v.visitor_id, r.id as uid, e.name, e.props, e.created_at as at
      from seen v join analytics_events e on e.session_id = v.id left join readers r on r.id = v.user_id
      where e.type = 'event' and e.created_at >= ${time(since)} and e.created_at < ${time(until)}
        -- 모의·시험 결제 화면의 행동은 어느 단계에도 넣지 않는다.
        and e.props->>'test' is distinct from 'true'
    )`;
}

/** 다음 단계와, 그 단계를 거치지 않고 더 뒤로 간 경우. joined는 가입한 계정을 브라우저 쪽에서 본 값이다. */
const PATHS: [StepKey, string, boolean][] = [
  ["visit", "send", true], ["visit", "five", false], ["visit", "joined", false],
  ["send", "five", true], ["send", "joined", false],
  ["five", "joined", true],
  ["join", "chat", true], ["join", "low", false], ["join", "select", false], ["join", "pay", false], ["join", "paid", false],
  ["chat", "low", true], ["chat", "select", false], ["chat", "pay", false], ["chat", "paid", false],
  ["low", "select", true], ["low", "pay", false], ["low", "paid", false],
  ["select", "pay", true], ["select", "paid", false],
  ["pay", "paid", true],
];

/** 브라우저가 시각을 남기는 단계. 나머지는 모두 서버 시각이라 순서를 그대로 믿는다. */
const BROWSER_TIMED: ReadonlySet<string> = new Set<StepKey>(["send", "five", "low", "select"]);

function stepRows(since: Date, until: Date) {
  const paths = sql.join(PATHS.map(([from, to, direct]) => {
    // 브라우저 이벤트는 기기 시계로 남아 서버 기록과 최대 15분 어긋날 수 있다 (lib/analytics/collect.ts).
    const slack = BROWSER_TIMED.has(from) || BROWSER_TIMED.has(to) ? "15 minutes" : "0 minutes";
    return sql`(${from}::text, ${to}::text, ${direct}::boolean, ${slack}::interval)`;
  }), sql`,`);
  return rows<{ step: StepKey; week: string } & Cell>(sql`
    with ${audience(since, until)}, links as (
      select visitor_id, user_id from analytics_sessions where visitor_id is not null and user_id is not null and consent
      union
      -- 인앱에서 체험하고 외부 브라우저에서 가입하면 원래 방문의 회원이 비어 있을 수 있다.
      select s.visitor_id, t.user_id from ad_guest_trials t join analytics_sessions s on s.id = t.session_id
      where t.user_id is not null and s.visitor_id is not null
    ), first_chat as (
      -- 이관한 체험 답변은 ai_usage에 회원이 없어 들어오지 않는다.
      select a.user_id, min(a.created_at) as at from ai_usage a join readers r on r.id = a.user_id
      where a.kind = 'chat' and a.ok and a.room_id is not null group by a.user_id
    ), purchases as (
      select o.user_id, o.created_at, case when o.status = 'paid' and o.amount > o.refunded_amount then o.paid_at end as paid_at
      from orders o join readers r on r.id = o.user_id where not o.auto and o.provider in (${providers})
    ), steps as (
      select 'visit' as step, visitor_id as who, started_at as at from seen
      union all select 'send', visitor_id, at from actions where name in ('guest_first_send','guest_first_reply')
      union all select 'five', visitor_id, at from actions
        where name = 'guest_signup_prompt' or (name = 'guest_reply_visible' and props->>'turn' = ${String(GUEST_LIMIT)})
      union all select 'join', id, created_at from readers
      union all select 'joined', l.visitor_id, r.created_at from links l join readers r on r.id = l.user_id
      union all select 'chat', user_id, at from first_chat
      union all select 'low', uid, at from actions where uid is not null and name in ('room_low','room_insufficient')
      union all select 'select', uid, at from actions where uid is not null and name in ('room_product_select','store_product_select')
      union all select 'pay', user_id, created_at from purchases
      union all select 'paid', user_id, paid_at from purchases where paid_at is not null
    ), firsts as (
      select step, who, ${weekOf(sql`at`)} as week, min(at) as at from steps
      where at >= ${time(since)} and at < ${time(until)} group by 1, 2, 3
    ), paths(step, next, direct, slack) as (values ${paths}), moves as (
      select f.step, f.week, f.who, bool_or(p.direct) as direct
      from firsts f join paths p on p.step = f.step join steps n on n.step = p.next and n.who = f.who
        and n.at >= f.at - p.slack and n.at < f.at + ${`${FOLLOW_DAYS} days`}::interval and n.at < ${time(until)}
      group by 1, 2, 3
    )
    select f.step, f.week, count(*)::int as people,
      count(*) filter(where m.direct)::int as moved, count(*) filter(where not m.direct)::int as skipped
    from firsts f left join moves m on m.step = f.step and m.week = f.week and m.who = f.who
    where f.step <> 'joined' group by 1, 2`);
}

export type PayMethodRow = { week: string; method: string; opened: number; paid: number; canceled: number; failed: number };
export type CouponRow = { week: string; choice: string; people: number };

/**
 * 결제수단별 결제창·결과와 결제 동의 때 고른 쿠폰. 결제수단 선택과 쿠폰 선택이 반영되기 전에는 빈 목록이다.
 * 결과는 결제 화면에서 돌아온 회원만 남으므로 승인 인원의 기준은 언제나 주문이다.
 */
function choiceRows(since: Date, until: Date) {
  const week = weekOf(sql`at`);
  const people = (condition: SQL) => sql`count(distinct uid) filter(where ${condition})::int`;
  return Promise.all([
    rows<PayMethodRow>(sql`
      with ${audience(since, until)}
      select ${week} as week, props->>'method' as method, ${people(sql`name = 'pay_window_open'`)} as opened,
        ${people(sql`name = 'pay_result' and props->>'outcome' = 'paid'`)} as paid,
        ${people(sql`name = 'pay_result' and props->>'outcome' = 'canceled'`)} as canceled,
        ${people(sql`name = 'pay_result' and props->>'outcome' = 'failed'`)} as failed
      from actions where uid is not null and name in ('pay_window_open','pay_result') and props->>'method' ~ '^[a-z]{2,20}$'
      group by 1, 2 order by opened desc, method`),
    rows<CouponRow>(sql`
      with ${audience(since, until)}
      select ${week} as week, props->>'coupon' as choice, count(distinct uid)::int as people
      from actions where uid is not null and name in ('room_checkout_consent','store_checkout_consent')
        and props->>'coupon' in ('use','keep','none') group by 1, 2`),
    rows<{ week: string; makers: number }>(sql`
      with ${audience(since, until)}
      select ${weekOf(sql`u.created_at`)} as week, count(*)::int as makers from "user" u join makers m on m.id = u.id
      where u.role = 'user' and u.created_at >= ${time(since)} and u.created_at < ${time(until)}
        and not exists(select 1 from internal_users i where i.id = u.id) group by 1`),
  ]);
}

/** 호출하는 서버 화면에서 requireAdmin()을 먼저 수행한다. */
export async function weeklyFunnel(count: number, until = new Date()) {
  const frames = recentWeeks(kstDay(until), count);
  const since = new Date(`${frames.at(-1)!.start}T00:00:00+09:00`);
  const [steps, [methods, coupons, makers]] = await Promise.all([stepRows(since, until), choiceRows(since, until)]);
  const weeks = frames.map<Week>(frame => ({
    ...frame,
    cells: Object.fromEntries(steps.filter(r => r.week === frame.start)
      .map(({ step, people, moved, skipped }) => [step, { people, moved, skipped }])),
  }));
  return { weeks, methods, coupons, makers: new Map(makers.map(r => [r.week, r.makers])) };
}
