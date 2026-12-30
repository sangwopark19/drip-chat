import "server-only";
import { gte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { readerDaily } from "@/db/schema";
import { analyticsScope, readerAccounts } from "@/lib/analytics/audience";
import { REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { kstDay, shiftDay } from "@/lib/points";
import type { ReaderDay, ReaderMetric } from "@/lib/reader-metrics";
import { attendanceRules } from "@/lib/settings";

/*
 * 날짜별 재방문 집계. 대화 횟수는 방을 지워도 남는 답변 호출 기록(ai_usage)으로 세고 대화 내용은 읽지 않는다.
 * 하루가 끝나 숫자가 더 변하지 않을 때 한 번만 적는다. 그래서 나중에 방을 지우거나 탈퇴해도 지난 숫자가 줄지 않는다.
 * 저장하는 것은 날짜·항목·횟수뿐이라 이 표만으로는 누구인지 알 수 없다.
 */

/** 처음 실행하거나 며칠 멈췄을 때 거슬러 채우는 날 수. 무료 답변 기록을 30일만 보관하므로 그 안으로 둔다. */
const BACKFILL_DAYS = 28;

type Row = { day: string; metric: string; total: number };

async function rows(query: SQL): Promise<Row[]> {
  const result: unknown = await db.execute(query);
  return Array.isArray(result) ? result : (result as { rows: Row[] }).rows;
}

const providers = sql.join(REAL_ORDER_PROVIDERS.map(p => sql`${p}`), sql`,`);

/** 집계할 날들과 그날 0시·다음 날 0시(한국 시간), 일반 이용자, 그 사람들이 받은 답변 */
const scope = (from: string, to: string) => sql`
  with ${analyticsScope({ readers: true })}, ${readerAccounts}, days as (
    select to_char(d, 'YYYY-MM-DD') as day, d at time zone 'Asia/Seoul' as starts, (d + interval '1 day') at time zone 'Asia/Seoul' as ends
    from generate_series(${from}::timestamp, ${to}::timestamp, interval '1 day') d
  ), chats as (
    select a.user_id, a.created_at as at from ai_usage a join readers r on r.id = a.user_id
    where not a.admin_test and a.kind = 'chat' and a.ok and a.room_id is not null
      and a.created_at >= (select min(starts) from days) and a.created_at < (select max(ends) from days) + interval '3 days'
  )`;

/** 칸마다 한 줄로 바꾼다. 없는 날도 0으로 남겨 '집계하지 않은 날'과 구분한다. */
const unpivot = (metrics: ReaderMetric[]) => sql`
  select day, metric, total from measured, lateral (values ${sql.join(metrics.map(m => sql`(${m}::text, ${sql.identifier(m)}::int)`), sql`,`)}) v(metric, total)`;

function signupRows(from: string, to: string) {
  return rows(sql`${scope(from, to)}, joined as (
    select d.day, r.id,
      exists(select 1 from chats c where c.user_id = r.id and c.at >= r.created_at and c.at < r.created_at + interval '24 hours') as chatted,
      exists(select 1 from chats c where c.user_id = r.id and c.at >= r.created_at + interval '24 hours' and c.at < r.created_at + interval '48 hours') as returned
    from days d join readers r on r.created_at >= d.starts and r.created_at < d.ends
  ), measured as (
    select d.day, count(j.id) as signups, count(*) filter(where j.chatted) as chatted, count(*) filter(where j.returned) as returned,
      -- 첫날에는 대화하지 않고 다음 날 처음 대화한 회원도 있어 둘 다 한 회원을 따로 센다.
      count(*) filter(where j.chatted and j.returned) as chatted_returned
    from days d left join joined j on j.day = d.day group by d.day
  ) ${unpivot(["signups", "chatted", "returned", "chatted_returned"])}`);
}

function activityRows(from: string, to: string) {
  return rows(sql`${scope(from, to)}, measured as (
    select d.day,
      (select count(distinct c.user_id) from chats c where c.at >= d.starts and c.at < d.ends) as active,
      (select count(*) from chats c where c.at >= d.starts and c.at < d.ends) as replies,
      (select count(*) from ai_usage a where a.user_id is null and a.note = 'guest' and not a.admin_test and a.kind = 'chat' and a.ok
        and a.created_at >= d.starts and a.created_at < d.ends) as guest_replies
    from days d
  ) ${unpivot(["active", "replies", "guest_replies"])}`);
}

function spentRows(from: string, to: string, limit: number) {
  return rows(sql`${scope(from, to)}, spent as (
    select f.user_id, d.day, d.ends, max(f.created_at) as at
    from days d join free_reply_uses f on f.day = d.day join readers r on r.id = f.user_id
    group by 1, 2, 3 having count(*) >= ${limit}
  ), outcomes as (
    select s.day,
      exists(select 1 from chats c where c.user_id = s.user_id and c.at >= s.ends and c.at < s.ends + interval '1 day') as back,
      exists(select 1 from orders o where o.user_id = s.user_id and o.provider in (${providers}) and not o.auto and o.status = 'paid'
        and o.amount > o.refunded_amount and o.paid_at >= s.at and o.paid_at < s.ends + interval '1 day') as paid
    from spent s
  ), measured as (
    select d.day, count(o.day) as spent, count(*) filter(where o.back) as spent_back,
      count(*) filter(where o.paid) as spent_paid, count(*) filter(where o.back or o.paid) as spent_next
    from days d left join outcomes o on o.day = d.day group by d.day
  ) ${unpivot(["spent", "spent_back", "spent_paid", "spent_next"])}`);
}

function mailRows(from: string, to: string) {
  const group = (kind: string) => sql`count(*) filter(where m.kind = ${kind})`;
  const back = (kind: string) => sql`count(*) filter(where m.kind = ${kind} and m.back)`;
  return rows(sql`${scope(from, to)}, mails as (
    -- 비교군은 보내는 쪽과 같은 때에 나누므로 그 시각부터 24시간을 똑같이 본다.
    -- 신청은 제작자와 내부 계정도 할 수 있으므로 대화를 세는 회원(readers)만 남긴다.
    select s.day, s.kind, exists(select 1 from chats c where c.user_id = s.user_id
      and c.at >= coalesce(s.sent_at, s.created_at) and c.at < coalesce(s.sent_at, s.created_at) + interval '24 hours') as back
    from return_reminders s join readers r on r.id = s.user_id
    where s.day in (select day from days) and (s.sent_at is not null or s.kind = 'control')
  ), measured as (
    select d.day, ${group("asked")} as mail_asked, ${back("asked")} as mail_asked_back, ${group("test")} as mail_test,
      ${back("test")} as mail_test_back, ${group("control")} as mail_control, ${back("control")} as mail_control_back
    from days d left join mails m on m.day = d.day group by d.day
  ) ${unpivot(["mail_asked", "mail_asked_back", "mail_test", "mail_test_back", "mail_control", "mail_control_back"])}`);
}

/** 끝난 날 가운데 아직 적지 않은 날을 적는다 (일일 cron). 같은 날을 다시 실행해도 바뀌지 않는다. */
export async function recordReaderDays(now = new Date()) {
  const today = kstDay(now);
  const oldest = shiftDay(today, -BACKFILL_DAYS);
  const [saved, { free }] = await Promise.all([
    db.select({ day: readerDaily.day, metric: readerDaily.metric }).from(readerDaily).where(gte(readerDaily.day, oldest)),
    attendanceRules(today),
  ]);
  const done = new Set(saved.map(row => `${row.metric}/${row.day}`));
  /** 지난날 수가 lag 이상이어야 숫자가 확정된다. */
  const missing = async (metric: ReaderMetric, lag: number, read: (from: string, to: string) => Promise<Row[]>) => {
    const last = shiftDay(today, -lag);
    let from = oldest;
    while (from <= last && done.has(`${metric}/${from}`)) from = shiftDay(from, 1);
    return from <= last ? read(from, last) : [];
  };
  // 한 번에 하나씩 읽어 작은 연결 풀을 다른 요청과 나눠 쓴다.
  const found = [
    ...await missing("signups", 3, signupRows),
    ...await missing("active", 1, activityRows),
    // 하루 횟수를 정하지 않은 동안에는 다 쓴 사람도 없다.
    ...await missing("spent", 2, (from, to) => spentRows(from, to, free?.limit ?? Number.MAX_SAFE_INTEGER)),
    ...await missing("mail_asked", 2, mailRows),
  ];
  if (found.length) await db.insert(readerDaily).values(found.map(({ day, metric, total }) => ({ day, metric, total: Number(total) }))).onConflictDoNothing();
  return found.length;
}

/** 최근 days일의 집계를 최신 날짜부터. 아직 적지 않은 항목은 비어 있다. */
export async function readerDays(days: number, now = new Date()): Promise<ReaderDay[]> {
  const today = kstDay(now);
  const saved = await db.select().from(readerDaily).where(gte(readerDaily.day, shiftDay(today, -days)));
  return Array.from({ length: days }, (_, i) => {
    const day = shiftDay(today, -1 - i);
    return { day, ...Object.fromEntries(saved.filter(r => r.day === day).map(r => [r.metric, r.total])) } as ReaderDay;
  });
}
