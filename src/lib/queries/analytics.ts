import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { analyticsScope } from "@/lib/analytics/audience";
import { db } from "@/db";
import { shareReport } from "./share-report";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { kstDay, shiftDay } from "@/lib/points";

/*
 * 관리자 방문 분석 조회 (테이블: analytics_sessions·analytics_events, 수집: lib/analytics/collect.ts).
 * 권한 확인은 호출하는 페이지에서 requireAdmin()으로 먼저 한다. 날짜는 한국 시간 기준이다.
 *
 * 숫자 읽는 법
 * - 페이지 조회·체류 시간·기기·지역·유입: 분석을 끈 세션 포함. 내부·자동 접속 의심 기록은 모든 지표에서 제외
 * - 방문자·재방문·클릭·이벤트·방문자별 기록·전환: consent=true 방문만 (2026-12-11부터 기본, 그 전에는 쿠키 '모두 허용'. 끈 방문은 방문자를 구분할 수 없다)
 */

export const ANALYTICS_PERIODS = ["1", "7", "30", "90"] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

export const HEATMAP_DEVICES = ["mobile", "tablet", "desktop"] as const;
export type HeatmapDevice = (typeof HEATMAP_DEVICES)[number];

/** 히트맵 기기 구분 = 클릭할 때의 화면 너비 */
const DEVICE_WIDTH: Record<HeatmapDevice, [number, number]> = { mobile: [0, 767], tablet: [768, 1023], desktop: [1024, 100_000] };

const kstStart = (day: string) => new Date(`${day}T00:00:00+09:00`);

export function periodRange(period: AnalyticsPeriod) {
  const today = kstDay();
  const from = shiftDay(today, -(Number(period) - 1));
  return { today, from, since: kstStart(from) };
}

/** db.execute 결과를 행 배열로 (postgres-js는 배열, PGlite는 { rows }) */
async function rows<T>(query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const realProviders = sql.join(
  REAL_ORDER_PROVIDERS.map((p) => sql`${p}`),
  sql`, `,
);

export type DailyPoint = { day: string; pageviews: number; visitors: number };

// 14개 지표에서 사내·수집기 제외와 이벤트 연결을 반복하지 않는다.
// 기간 이전에 시작된 세션도 재방문, 자정을 넘긴 조회와 가입 연결에 필요하다.
async function overviewRows<T extends unknown[]>(since: SQL, ...queries: { [K in keyof T]: SQL<T[K]> }) {
  const columns = queries.map(query => sql`coalesce((select json_agg(r) from (${query}) r), '[]'::json)`);
  const [row] = await rows<{ data: { [K in keyof T]: T[K][] } }>(sql`
    with ${analyticsScope()}, visits_in_scope as materialized (
      select id, visitor_id, user_id, consent, started_at, last_seen_at, pageviews,
        referrer_host, utm_source, utm_medium, utm_campaign, landing_path, device, browser, os, country, region
      from report_sessions
    ), recent_events as materialized (
      select e.type, e.path, e.name, e.created_at, e.session_id, e.duration_ms, e.scroll_depth, s.consent, s.visitor_id
      from analytics_events e join visits_in_scope s on s.id = e.session_id
      where e.created_at >= ${since}
    )
    select json_build_array(${sql.join(columns, sql`, `)}) as data
  `);
  return row.data;
}

/** 개요 화면 전체 */
export async function analyticsOverview(period: AnalyticsPeriod) {
  await connection();
  const { today, from, since } = periodRange(period);
  return loadOverview(today, from, since.toISOString());
}

const loadOverview = shareReport(async (today: string, from: string, since: string) => {
  const s = ts(new Date(since));

  const [[totals], [pages], [live], daily, referrers, campaigns, landings, topPages, devices, browsers, systems, regions, events, [funnel]] =
    await overviewRows(s,
      sql<{ sessions: number; consentSessions: number; visitors: number; returning: number; bounces: number; members: number }>`
        with v as (
          select visitor_id, count(*) as visits
          from visits_in_scope where consent and visitor_id is not null
          group by visitor_id having max(last_seen_at) >= ${s}
        )
        select
          (select count(*) from visits_in_scope where started_at >= ${s})::int as "sessions",
          (select count(*) from visits_in_scope where started_at >= ${s} and consent)::int as "consentSessions",
          (select count(distinct visitor_id) from visits_in_scope where last_seen_at >= ${s} and consent)::int as "visitors",
          (select count(*) from v where visits >= 2)::int as "returning",
          (select count(*) from visits_in_scope where started_at >= ${s} and consent and pageviews <= 1)::int as "bounces",
          (select count(distinct user_id) from visits_in_scope where last_seen_at >= ${s} and user_id is not null)::int as "members"
      `,
      sql<{ pageviews: number; consentPageviews: number; avgMs: number | null; medianMs: number | null; avgScroll: number | null; clicks: number }>`
        select
          count(*) filter (where e.type = 'pageview')::int as "pageviews",
          count(*) filter (where e.type = 'pageview' and e.consent)::int as "consentPageviews",
          avg(e.duration_ms) filter (where e.type = 'pageview' and e.duration_ms > 0)::float8 as "avgMs",
          percentile_cont(0.5) within group (order by e.duration_ms) filter (where e.type = 'pageview' and e.duration_ms > 0)::float8 as "medianMs",
          avg(e.scroll_depth) filter (where e.type = 'pageview' and e.scroll_depth is not null)::float8 as "avgScroll",
          count(*) filter (where e.type = 'click')::int as "clicks"
        from recent_events e
      `,
      sql<{ active: number }>`select count(*)::int as "active" from visits_in_scope where last_seen_at >= now() - interval '5 minutes'`,
      sql<DailyPoint>`
        select to_char(e.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as "day",
          count(*)::int as "pageviews",
          count(distinct e.visitor_id) filter (where e.consent)::int as "visitors"
        from recent_events e where e.type = 'pageview'
        group by 1 order by 1
      `,
      sql<{ host: string; sessions: number; visitors: number }>`
        select referrer_host as "host", count(*)::int as "sessions", count(distinct visitor_id) filter (where consent)::int as "visitors"
        from visits_in_scope where started_at >= ${s}
        group by 1 order by 2 desc, 1 limit 15
      `,
      sql<{ source: string; medium: string; campaign: string; sessions: number; visitors: number; signups: number }>`
        select utm_source as "source", utm_medium as "medium", utm_campaign as "campaign",
          count(*)::int as "sessions",
          count(distinct visitor_id) filter (where consent)::int as "visitors",
          count(distinct s.user_id) filter (where u.created_at >= ${s})::int as "signups"
        from visits_in_scope s left join "user" u on u.id = s.user_id
        where s.started_at >= ${s} and (utm_source <> '' or utm_medium <> '' or utm_campaign <> '')
        group by 1, 2, 3 order by 4 desc, 1, 2, 3 limit 20
      `,
      sql<{ path: string; sessions: number; consentSessions: number; bounces: number }>`
        select landing_path as "path", count(*)::int as "sessions",
          count(*) filter (where consent)::int as "consentSessions",
          count(*) filter (where consent and pageviews <= 1)::int as "bounces"
        from visits_in_scope where started_at >= ${s}
        group by 1 order by 2 desc, 1 limit 15
      `,
      sql<{ path: string; views: number; sessions: number; avgMs: number | null; avgScroll: number | null }>`
        select path as "path", count(*)::int as "views", count(distinct session_id)::int as "sessions",
          avg(duration_ms) filter (where duration_ms > 0)::float8 as "avgMs",
          avg(scroll_depth) filter (where scroll_depth is not null)::float8 as "avgScroll"
        from recent_events where type = 'pageview'
        group by 1 order by 2 desc, 1 limit 30
      `,
      sql<{ label: string; sessions: number; visitors: number }>`
        with latest as (
          select distinct on (visitor_id) device from visits_in_scope
          where consent and visitor_id is not null and last_seen_at >= ${s}
          order by visitor_id, last_seen_at desc, started_at desc, id desc
        ), visits as (
          select device, count(*)::int as sessions from visits_in_scope where started_at >= ${s} group by device
        )
        select device as label, coalesce(sessions, 0) as sessions, count(latest.device)::int as visitors
        from visits full join latest using (device) group by device, sessions order by visitors desc, device
      `,
      breakdown(sql`browser`, s),
      breakdown(sql`os`, s),
      breakdown(sql`case when country = '' then '' when country = 'KR' then coalesce(nullif(region, ''), '국내') else country end`, s),
      sql<{ name: string; count: number; sessions: number }>`
        select name as "name", count(*)::int as "count", count(distinct session_id)::int as "sessions"
        from recent_events where type = 'event'
        group by 1 order by 2 desc, 1 limit 30
      `,
      // 전환: 구분한 방문자(consent=true) 중 이 기간에 가입하고 로그인해 방문 기록과 이어진 회원 → 대화 → 결제
      sql<{ visitors: number; signups: number; chatted: number; paid: number; allSignups: number }>`
        with members as (
          select distinct s.user_id from visits_in_scope s join "user" u on u.id = s.user_id
          where s.user_id is not null and u.created_at >= ${s}
        )
        select
          (select count(distinct visitor_id) from visits_in_scope where consent and last_seen_at >= ${s})::int as "visitors",
          (select count(*) from members)::int as "signups",
          (select count(*) from members m where exists (
            select 1 from chat_rooms r join messages msg on msg.room_id = r.id
            where r.user_id = m.user_id and msg.role = 'user' and msg.created_at >= r.created_at
          ))::int as "chatted",
          (select count(*) from members m where exists (
            select 1 from orders o where o.user_id = m.user_id and o.status = 'paid' and o.provider in (${realProviders})
          ))::int as "paid",
          (select count(*) from "user" where created_at >= ${s} and id not in (select id from internal_users))::int as "allSignups"
      `,
    );

  // 빈 날도 0으로 채운다
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const days: DailyPoint[] = [];
  for (let day = from; day <= today; day = shiftDay(day, 1)) days.push(byDay.get(day) ?? { day, pageviews: 0, visitors: 0 });

  return {
    today,
    from,
    totals: { ...totals, ...pages, active: live?.active ?? 0 },
    daily: days,
    referrers,
    campaigns,
    landings,
    topPages,
    devices,
    browsers,
    systems,
    regions,
    events,
    funnel,
  };
});

function breakdown(column: SQL, s: SQL) {
  return sql<{ label: string; sessions: number; visitors: number }>`
    select ${column} as "label", count(*)::int as "sessions", count(distinct visitor_id) filter (where consent)::int as "visitors"
    from visits_in_scope where started_at >= ${s}
    group by 1 order by 2 desc, 1 limit 10
  `;
}

export const VISITOR_FILTERS = ["all", "member", "guest"] as const;
export type VisitorFilter = (typeof VISITOR_FILTERS)[number];

export type VisitorRow = {
  visitorId: string;
  firstSeen: Date;
  lastSeen: Date;
  sessions: number;
  pageviews: number;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  referrerHost: string;
  utmSource: string;
  utmCampaign: string;
  landingPath: string;
  device: string;
  browser: string;
  os: string;
  country: string;
  region: string;
  city: string;
};

const VISITOR_PAGE_SIZE = 30;

/** 구분한 방문자(consent=true) 목록 (마지막 방문 순). user를 주면 그 회원과 이어진 방문자만, q는 회원 이름·이메일·방문자 ID 검색 */
export async function analyticsVisitors(opts: { filter: VisitorFilter; q: string; userId: string; page: number }) {
  await connection();
  const conds: SQL[] = [sql`consent`, sql`visitor_id is not null`];
  if (opts.userId) conds.push(sql`visitor_id in (select visitor_id from report_sessions where user_id = ${opts.userId})`);
  if (opts.q) {
    const like = `%${opts.q.replace(/[\\%_]/g, "\\$&")}%`;
    conds.push(sql`(visitor_id = ${opts.q} or visitor_id in (
      select s2.visitor_id from report_sessions s2 join "user" u2 on u2.id = s2.user_id where u2.email ilike ${like} or u2.name ilike ${like}
    ))`);
  }
  const having = opts.filter === "member" ? sql`having bool_or(user_id is not null)` : opts.filter === "guest" ? sql`having not bool_or(user_id is not null)` : sql``;
  const offset = (opts.page - 1) * VISITOR_PAGE_SIZE;

  const list = await rows<VisitorRow>(sql`
    with ${analyticsScope()}, v as (
      select visitor_id, min(started_at) as first_seen, max(last_seen_at) as last_seen, count(*)::int as sessions, sum(pageviews)::int as pageviews,
        (array_agg(user_id order by last_seen_at desc) filter (where user_id is not null))[1] as user_id
      from report_sessions where ${sql.join(conds, sql` and `)}
      group by visitor_id ${having}
      order by last_seen desc
      limit ${VISITOR_PAGE_SIZE + 1} offset ${offset}
    )
    select v.visitor_id as "visitorId", v.first_seen as "firstSeen", v.last_seen as "lastSeen", v.sessions as "sessions", v.pageviews as "pageviews",
      v.user_id as "userId", u.name as "userName", u.email as "userEmail",
      f.referrer_host as "referrerHost", f.utm_source as "utmSource", f.utm_campaign as "utmCampaign", f.landing_path as "landingPath",
      f.device as "device", f.browser as "browser", f.os as "os", f.country as "country", f.region as "region", f.city as "city"
    from v
    join lateral (select * from report_sessions s where s.visitor_id = v.visitor_id order by s.started_at limit 1) f on true
    left join "user" u on u.id = v.user_id
    order by v.last_seen desc
  `);
  return {
    items: list.slice(0, VISITOR_PAGE_SIZE).map((r) => ({ ...r, firstSeen: new Date(r.firstSeen), lastSeen: new Date(r.lastSeen) })),
    page: opts.page,
    hasNext: list.length > VISITOR_PAGE_SIZE,
  };
}

export type JourneyEvent = {
  id: string;
  sessionId: string;
  type: string;
  name: string;
  path: string;
  search: string;
  title: string;
  durationMs: number | null;
  scrollDepth: number | null;
  props: Record<string, unknown>;
  createdAt: Date;
};

export type JourneySession = {
  id: string;
  userId: string | null;
  startedAt: Date;
  lastSeenAt: Date;
  landingPath: string;
  referrer: string;
  referrerHost: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string;
  utmContent: string;
  device: string;
  browser: string;
  os: string;
  screenWidth: number | null;
  screenHeight: number | null;
  language: string;
  country: string;
  region: string;
  city: string;
  pageviews: number;
  events: number;
  timeline: JourneyEvent[];
};

/** 방문자 한 명의 세션(최근 50개)과 그 안의 기록 */
export async function analyticsJourney(visitorId: string) {
  await connection();
  const sessions = await rows<Omit<JourneySession, "timeline">>(sql`
    with ${analyticsScope()}
    select id as "id", user_id as "userId", started_at as "startedAt", last_seen_at as "lastSeenAt", landing_path as "landingPath",
      referrer as "referrer", referrer_host as "referrerHost", utm_source as "utmSource", utm_medium as "utmMedium", utm_campaign as "utmCampaign",
      utm_term as "utmTerm", utm_content as "utmContent", device as "device", browser as "browser", os as "os",
      screen_width as "screenWidth", screen_height as "screenHeight", language as "language", country as "country", region as "region", city as "city",
      pageviews as "pageviews", events as "events"
    from report_sessions where visitor_id = ${visitorId} and consent
    order by started_at desc limit 50
  `);
  if (sessions.length === 0) return null;

  const ids = sql.join(
    sessions.map((s) => sql`${s.id}`),
    sql`, `,
  );
  const events = await rows<JourneyEvent>(sql`
    with ${analyticsScope()}
    select id as "id", session_id as "sessionId", type as "type", name as "name", path as "path", search as "search", title as "title",
      duration_ms as "durationMs", scroll_depth as "scrollDepth", props as "props", created_at as "createdAt"
    from report_events where session_id in (${ids})
    order by created_at asc limit 3000
  `);
  const userIds = [...new Set(sessions.map((s) => s.userId).filter((v): v is string => !!v))];
  const users = userIds.length
    ? await rows<{ id: string; name: string; email: string; createdAt: Date }>(sql`
        select id as "id", name as "name", email as "email", created_at as "createdAt" from "user"
        where id in (${sql.join(
          userIds.map((id) => sql`${id}`),
          sql`, `,
        )})
      `)
    : [];

  const bySession = new Map<string, JourneyEvent[]>();
  for (const e of events) {
    const list = bySession.get(e.sessionId) ?? [];
    list.push({ ...e, createdAt: new Date(e.createdAt), props: (typeof e.props === "string" ? JSON.parse(e.props) : e.props) ?? {} });
    bySession.set(e.sessionId, list);
  }
  return {
    visitorId,
    users: users.map((u) => ({ ...u, createdAt: new Date(u.createdAt) })),
    sessions: sessions.map((s) => ({
      ...s,
      startedAt: new Date(s.startedAt),
      lastSeenAt: new Date(s.lastSeenAt),
      timeline: bySession.get(s.id) ?? [],
    })) as JourneySession[],
    truncated: events.length >= 3000,
  };
}

export type HeatmapPoint = { x: number; y: number; vw: number; dh: number; sel: string; ox: number; oy: number };

/** 히트맵: 클릭이 많은 페이지 목록, 고른 페이지·기기의 클릭 좌표(최근 5,000개)와 많이 누른 대상 */
export async function analyticsHeatmap(opts: { period: AnalyticsPeriod; path: string; device: HeatmapDevice }) {
  await connection();
  const { since, from, today } = periodRange(opts.period);
  const s = ts(since);
  const [min, max] = DEVICE_WIDTH[opts.device];
  const width = sql`(props->>'vw')::int`;

  const pages = await rows<{ path: string; clicks: number }>(sql`
    with ${analyticsScope()}
    select path as "path", count(*)::int as "clicks" from report_events
    where type = 'click' and created_at >= ${s} and ${width} between ${min} and ${max}
    group by 1 order by 2 desc limit 40
  `);
  const path = opts.path || pages[0]?.path || "";
  if (!path) return { from, today, pages, path, points: [] as HeatmapPoint[], targets: [], total: 0, pageviews: 0 };

  const where = sql`type = 'click' and created_at >= ${s} and path = ${path} and ${width} between ${min} and ${max}`;
  const [points, targets, [count]] = await Promise.all([
    rows<HeatmapPoint>(sql`
      with ${analyticsScope()}
      select (props->>'x')::int as "x", (props->>'y')::int as "y", (props->>'vw')::int as "vw", (props->>'dh')::int as "dh",
        coalesce(props->>'sel', '') as "sel", coalesce((props->>'ox')::float8, 0) as "ox", coalesce((props->>'oy')::float8, 0) as "oy"
      from report_events where ${where}
      order by created_at desc limit 5000
    `),
    rows<{ label: string; tag: string; href: string; clicks: number; sessions: number }>(sql`
      with ${analyticsScope()}
      select coalesce(props->>'tx', '') as "label", coalesce(props->>'tag', '') as "tag", coalesce(props->>'hr', '') as "href",
        count(*)::int as "clicks", count(distinct session_id)::int as "sessions"
      from report_events where ${where}
      group by 1, 2, 3 order by 4 desc limit 20
    `),
    rows<{ total: number; pageviews: number }>(sql`
      with ${analyticsScope()}
      select (select count(*) from report_events where ${where})::int as "total",
        (select count(*) from analytics_events e join report_sessions ss on ss.id = e.session_id
          where e.type = 'pageview' and e.created_at >= ${s} and e.path = ${path} and ss.consent and ${width} between ${min} and ${max})::int as "pageviews"
    `),
  ]);
  return { from, today, pages, path, points, targets, total: count?.total ?? 0, pageviews: count?.pageviews ?? 0 };
}

/** 회원 상세 화면에 붙이는 방문 기록 요약 */
export async function analyticsUserSummary(userId: string) {
  await connection();
  const [row] = await rows<{ visitors: number; sessions: number; pageviews: number; lastSeen: Date | null }>(sql`
    with ${analyticsScope()}
    select count(distinct visitor_id)::int as "visitors", count(*)::int as "sessions", coalesce(sum(pageviews), 0)::int as "pageviews", max(last_seen_at) as "lastSeen"
    from report_sessions where user_id = ${userId}
  `);
  return { visitors: row?.visitors ?? 0, sessions: row?.sessions ?? 0, pageviews: row?.pageviews ?? 0, lastSeen: row?.lastSeen ? new Date(row.lastSeen) : null };
}
