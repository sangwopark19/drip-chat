import "server-only";
import { and, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { adDailyCosts } from "@/db/schema";
import { creativeKeys, type Creative } from "@/lib/ads/creatives";
import { channelOf } from "@/lib/ads/spend";
import { ANALYTICS_EVENT_RETENTION_DAYS } from "@/lib/analytics/retention-days";
import { accountExclusions } from "@/lib/analytics/audience";
import { shiftDay } from "@/lib/points";
import { shareReport } from "./share-report";
import { adAttribution } from "./ad-attribution";

export const acquisitionChannels = ["youtube", "meta"] as const;
export type AcquisitionChannel = typeof acquisitionChannels[number];
const acquisitionCreatives = creativeKeys.filter(key => acquisitionChannels.some(channel => channelOf(key) === channel));
const registered = sql.join(acquisitionCreatives.map(key => sql`${key}`), sql`,`);

// 두 보고서 모두 일반 회원만 센다. 출시 후 제작을 시작한 회원은 유지한다.
const eligible = sql`u.role = 'user' and lower(trim(u.email)) not like '%@drip.local'
  and u.founding_cohort is distinct from 1
  and not exists(select 1 from beta_creator_recipients b where b.granted_user_id = u.id)`;

type Activity = { day: string; creative: Creative | ""; signups: number; auth: number };
type Cost = Pick<typeof adDailyCosts.$inferSelect, "day" | "creative" | "amount" | "fixed">;

export type Acquisition = {
  spend: number | null;
  signups: number;
  auth: number;
  fixed: boolean;
  incomplete: boolean;
  cpa: number | null;
};

function combine(rows: Omit<Acquisition, "cpa">[]): Acquisition {
  const spend = rows.some(r => r.spend !== null) ? rows.reduce((sum, r) => sum + (r.spend ?? 0), 0) : null;
  const signups = rows.reduce((sum, r) => sum + r.signups, 0);
  const incomplete = rows.some(r => r.incomplete);
  return {
    spend, signups, incomplete, auth: rows.reduce((sum, r) => sum + r.auth, 0), fixed: rows.some(r => r.fixed),
    cpa: !incomplete && spend !== null && signups > 0 ? Math.round(spend / signups) : null,
  };
}

export function acquisitionReport(activity: Activity[], costs: Cost[], start: string | null, today: string) {
  const keys = new Set<string>(acquisitionCreatives);
  const visits = new Map(activity.map(r => [r.day + "/" + r.creative, r]));
  const amounts = new Map(costs.map(r => [r.day + "/" + r.creative, r]));
  const dated = [...activity, ...costs].filter(r => keys.has(r.creative)).map(r => r.day).sort();
  const first = dated[0] ?? today;
  const last = dated.at(-1);
  const from = start ?? first;
  const retention = shiftDay(today, 1 - ANALYTICS_EVENT_RETENTION_DAYS);
  function channelDay(day: string, channel: AcquisitionChannel) {
    const entries = acquisitionCreatives.filter(key => channelOf(key) === channel).map(creative => {
      const key = day + "/" + creative;
      const visit = visits.get(key), cost = amounts.get(key);
      return {
        spend: cost?.amount ?? null, signups: visit?.signups ?? 0, auth: visit?.auth ?? 0,
        fixed: cost?.fixed ?? false, incomplete: !!visit && !cost,
      };
    });
    const row = combine(entries);
    // 집행 전 날짜, 중단된 개별 소재는 0원으로 만들지 않는다. 매체 전체 공백은 별도로 표시한다.
    if (last && day >= first && day <= last && row.spend === null) return { ...row, incomplete: true, cpa: null };
    return row;
  }
  const daily = [];
  for (let day = today; day >= from; day = shiftDay(day, -1)) {
    const youtube = channelDay(day, "youtube"), meta = channelDay(day, "meta");
    daily.push({ day, youtube, meta, total: combine([youtube, meta]) });
  }
  const youtube = combine(daily.map(r => r.youtube)), meta = combine(daily.map(r => r.meta));
  const total = combine([youtube, meta]);
  const expired = first < retention;
  if (expired) {
    // 이관 자료가 사라져도 회원 전체 수와 지출은 남는다. 추적 단가에만 보관 기한을 적용한다.
    for (const r of [youtube, meta, total]) r.cpa = null;
    for (const r of daily) if (r.day < retention) r.total.cpa = null;
  }
  return { from, first, last, today, daily, youtube, meta, total, expired };
}
export type AcquisitionReport = ReturnType<typeof acquisitionReport>;

type SignupDay = { day: string; signups: number; linked: number; excluded: number };

/** 가입일 기준. 가입 전날의 방문도 연결하므로 acquired 대신 signup_visits를 참조한다. */
function signupDays(since: Date, today: string) {
  const until = shiftDay(today, 1) + "T00:00:00+09:00";
  return sql`
    with staff as (${accountExclusions(true)}),
    matched as (
      select a.uid from signup_visits a join candidates v on v.id = a.id where v.creative in (${registered})
    )
    select to_char(u.created_at at time zone 'Asia/Seoul','YYYY-MM-DD') as day,
      count(*)::int as signups, count(m.uid)::int as linked, count(i.id)::int as excluded
    from "user" u left join matched m on m.uid = u.id left join internal_users i on i.id = u.id
    where u.created_at >= ${since.toISOString()}::timestamptz and u.created_at < ${until}::timestamptz
      and u.created_at <= now() and ${eligible} and not exists(select 1 from staff s where s.id = u.id)
    group by 1 order by 1
  `;
}

// 방문일·가입일 집계가 동일한 후보 방문과 계정별 마지막 유입을 한 번만 계산한다.
const acquisitionRows = shareReport(async (start: string | null, today: string, includeMembers: boolean) => {
  const since = start ? new Date(start + "T00:00:00+09:00") : new Date(0);
  const result = await db.execute(sql`
    with ${adAttribution(since)}, qualified as (
      select a.id, a.uid from acquired a join "user" u on u.id = a.uid where ${eligible}
    ), activity as (
      select to_char(v.started_at at time zone 'Asia/Seoul','YYYY-MM-DD') as day, v.creative,
        count(a.uid)::int as signups, count(a.uid) filter(where v.auth_entry)::int as auth
      from visits v left join qualified a on a.id = v.id
      group by 1,2
    )
    select (select json_agg(activity) from activity) as activity,
      ${includeMembers ? sql`(select json_agg(d order by d.day) from (${signupDays(since, today)}) d)` : sql`null`} as members
  `);
  type Result = { activity: Activity[] | null; members: SignupDay[] | null };
  const [row] = (Array.isArray(result) ? result : (result as { rows: Result[] }).rows) as Result[];
  return { rows: row.activity ?? [], memberDays: includeMembers ? row.members ?? [] : null };
});

/** 관리자 전용. 지출은 저장 직후에도 항상 새로 읽는다. */
export async function adAcquisition(start: string | null, today: string, includeMembers = false) {
  const [costs, { rows, memberDays }] = await Promise.all([
    db.select().from(adDailyCosts).where(and(start ? gte(adDailyCosts.day, start) : undefined, lte(adDailyCosts.day, today))),
    acquisitionRows(start, today, includeMembers),
  ]);
  const report = acquisitionReport(rows, costs, start, today);
  // 하단은 미등록 소재, 틱톡 등 모든 유료 소셜 방문과 비용을 포함한다. 상단 두 매체의 시작일로 자르지 않는다.
  const detailFrom = start ?? [...rows, ...costs].reduce((min, r) => r.day < min ? r.day : min, today);
  const editorDays = [];
  for (let day = today; day >= detailFrom && editorDays.length < 90; day = shiftDay(day, -1)) {
    editorDays.push(day);
  }
  return { report, costs, detailFrom, editorDays, members: memberDays && memberReport(report, memberDays) };
}

export function memberReport(report: AcquisitionReport, members: SignupDay[]) {
  const { first, total } = report;
  const byDay = new Map(members.map(r => [r.day, r.signups]));
  const signups = members.reduce((n, r) => n + r.signups, 0);
  const before = members.filter(r => report.last && r.day < first).reduce((n, r) => n + r.signups, 0);
  const linked = members.reduce((n, r) => n + r.linked, 0);
  const excluded = members.reduce((n, r) => n + r.excluded, 0);
  const daily = report.daily.map(row => {
    const count = byDay.get(row.day) ?? 0;
    return { ...row, total: { ...row.total, signups: count, cpa: unitSpend(row.total, count) } };
  });
  return { signups, before, linked, excluded, daily, since: members[0]?.day, cpa: unitSpend(total, signups),
    priorToTable: members.filter(r => r.day < report.from).reduce((n, r) => n + r.signups, 0),
    during: signups - before, duringCpa: unitSpend(total, signups - before), filteredCpa: unitSpend(total, signups - excluded) };
}

export function unitSpend(row: Acquisition, count: number) {
  return row.incomplete || row.spend === null || !count ? null : Math.round(row.spend / count);
}

export type MemberReport = ReturnType<typeof memberReport>;
