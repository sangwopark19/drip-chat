import "server-only";
import { and, count, eq, getTableName, gte, isNotNull, lt, lte, ne, sql, sum, type AnyColumn } from "drizzle-orm";
import { db } from "@/db";
import { characters, checkIns, chatRooms, creatorGrants, messages, orders, referrals, session, user } from "@/db/schema";
import { realPaidOrder } from "@/lib/club";
import { countsAsRealPayment, REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { shiftDay } from "@/lib/points";

/*
 * 마케팅 일 집계: 날짜(한국 시간) × 유입 코드(user.signupRef)의 숫자만 낸다. 사내 마케팅 판이 하루 한 번 받아 간다
 * (GET /api/marketing/daily). 사람 단위 줄·이메일·대화는 내지 않는다.
 *
 * - signups·active3·retained7은 **가입한 날** 줄에 붙는다(가입 뒤 며칠에 걸쳐 채워지므로 받는 쪽이 지난 8일을 다시 받는다).
 *   active3 = 가입한 날부터 7일 안에 출석 3일 또는 보낸 대화 30회, retained7 = 가입 7일 뒤 날짜에 출석·대화·로그인 갱신이 있음.
 * - firstPaid·revenue는 **결제한 날** 줄에 붙는다. firstPaid = 그날 첫 실결제를 한 사람 수, revenue = 그날 실결제 합계(원).
 *   취소·환불한 주문과 시험 결제는 뺀다(lib/club.ts realPaidOrder). 탈퇴해 사용자 연결이 끊긴 주문은 유입 코드 없는 줄로 간다.
 * - selected는 파운딩 제작자가 **된 날** 줄에 붙는다(user.foundingSince).
 * - newCreators·secondWorks는 작품을 처음 **전체 공개한 날** 줄에, 제작자의 유입 코드로 붙는다(characters.publishedAt).
 *   newCreators = 그날 첫 작품을 공개한 제작자 수, secondWorks = 그날 둘째 작품을 공개한 제작자 수. 지운 작품은 세지 않는다.
 * - grants는 첫 공개 지원금을 **준 날** 줄에, 제작자의 유입 코드로 붙는다(creator_grants kind=first, 작품 수).
 * - referrals는 추천인 코드를 **등록한 날** 줄에, 추천한 사람의 유입 코드로 붙는다(referrals.createdAt).
 */

export type MarketingDailyRow = {
  day: string;
  ref: string;
  signups: number;
  active3: number;
  retained7: number;
  firstPaid: number;
  revenue: number;
  selected: number;
  newCreators: number;
  secondWorks: number;
  grants: number;
  referrals: number;
};

/** 한 번에 받을 수 있는 기간(일) */
export const MARKETING_FEED_MAX_DAYS = 120;
const ACTIVE_WINDOW_DAYS = 7;
const ACTIVE_CHECK_INS = 3;
const ACTIVE_MESSAGES = 30;
const RETAINED_AFTER_DAYS = 7;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD 달력 날짜인지 */
export function isFeedDay(value: unknown): value is string {
  if (typeof value !== "string" || !DAY_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** 받을 기간을 확인한다. 문제가 있으면 사유를 돌려준다 */
export function feedRangeError(from: unknown, to: unknown): string | null {
  if (!isFeedDay(from) || !isFeedDay(to)) return "from·to는 YYYY-MM-DD 날짜여야 해요";
  if (from > to) return "from이 to보다 늦어요";
  if (shiftDay(from, MARKETING_FEED_MAX_DAYS - 1) < to) return `한 번에 ${MARKETING_FEED_MAX_DAYS}일까지만 받을 수 있어요`;
  return null;
}

/**
 * 표 이름을 붙인 칸 이름. drizzle은 표 하나만 읽는 select의 sql 조각에서 표 이름을 떼어, 안쪽 서브쿼리의 "id"·"user_id"가
 * 어느 표인지 모호해진다. 서브쿼리에 들어가는 칸은 이걸로 적는다.
 */
const col = (column: AnyColumn) => sql.raw(`"${getTableName(column.table)}"."${column.name}"`);
/** 한국 시간 날짜(YYYY-MM-DD) */
const kstDay = (column: AnyColumn) => sql<string>`to_char(${col(column)} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`;
/** 한국 시간 날짜에 n일을 더한 날짜(YYYY-MM-DD) */
const kstDayAfter = (column: AnyColumn, days: number) =>
  sql<string>`to_char((${col(column)} at time zone 'Asia/Seoul')::date + ${sql.raw(String(days))}, 'YYYY-MM-DD')`;
const startOf = (day: string) => new Date(`${day}T00:00:00+09:00`);
const between = (column: AnyColumn, from: string, to: string) => and(gte(column, startOf(from)), lt(column, startOf(shiftDay(to, 1))))!;

type Key = Pick<MarketingDailyRow, "day" | "ref">;

/** 가입한 날 × 유입 코드: 가입 · 3일 활성 · 7일 잔존 */
async function cohortRows(from: string, to: string) {
  const backDay = kstDayAfter(user.createdAt, RETAINED_AFTER_DAYS);
  const cohort = db
    .select({
      day: kstDay(user.createdAt).as("day"),
      ref: user.signupRef,
      attended: sql<number>`(select count(*) from ${checkIns} where ${col(checkIns.userId)} = ${col(user.id)}
        and ${col(checkIns.day)} between ${kstDay(user.createdAt)} and ${kstDayAfter(user.createdAt, ACTIVE_WINDOW_DAYS - 1)})`.as("attended"),
      sent: sql<number>`(select count(*) from ${messages} inner join ${chatRooms} on ${col(chatRooms.id)} = ${col(messages.roomId)}
        where not ${col(chatRooms.adminTest)} and ${col(chatRooms.userId)} = ${col(user.id)} and ${col(messages.role)} = 'user'
        and ${kstDay(messages.createdAt)} <= ${kstDayAfter(user.createdAt, ACTIVE_WINDOW_DAYS - 1)})`.as("sent"),
      back: sql<boolean>`(
        exists (select 1 from ${checkIns} where ${col(checkIns.userId)} = ${col(user.id)} and ${col(checkIns.day)} = ${backDay})
        or exists (select 1 from ${messages} inner join ${chatRooms} on ${col(chatRooms.id)} = ${col(messages.roomId)}
          where not ${col(chatRooms.adminTest)} and ${col(chatRooms.userId)} = ${col(user.id)} and ${col(messages.role)} = 'user' and ${kstDay(messages.createdAt)} = ${backDay})
        or exists (select 1 from ${session} where ${col(session.userId)} = ${col(user.id)}
          and (${kstDay(session.updatedAt)} = ${backDay} or ${kstDay(session.createdAt)} = ${backDay}))
      )`.as("back"),
    })
    .from(user)
    .where(between(user.createdAt, from, to))
    .as("cohort");
  return db
    .select({
      day: cohort.day,
      ref: cohort.ref,
      signups: count(),
      active3: sql<number>`count(*) filter (where ${cohort.attended} >= ${ACTIVE_CHECK_INS} or ${cohort.sent} >= ${ACTIVE_MESSAGES})`.mapWith(Number),
      retained7: sql<number>`count(*) filter (where ${cohort.back})`.mapWith(Number),
    })
    .from(cohort)
    .groupBy(cohort.day, cohort.ref);
}

/** 결제한 날 × 유입 코드: 첫 결제한 사람 수 · 결제액 */
async function paymentRows(from: string, to: string) {
  const real = [...REAL_ORDER_PROVIDERS, "mock"].filter(countsAsRealPayment);
  const firstOfUser = sql`not exists (select 1 from ${orders} as "earlier" where "earlier"."user_id" = ${col(orders.userId)}
    and "earlier"."status" = 'paid' and "earlier"."provider" in (${sql.join(real.map((p) => sql`${p}`), sql`, `)})
    and "earlier"."paid_at" < ${col(orders.paidAt)})`;
  const day = kstDay(orders.paidAt);
  const ref = sql<string>`coalesce(${user.signupRef}, '')`;
  return db
    .select({
      day,
      ref,
      firstPaid: sql<number>`count(distinct ${orders.userId}) filter (where ${firstOfUser})`.mapWith(Number),
      revenue: sum(sql`${orders.amount} - ${orders.refundedAmount}`).mapWith(Number),
    })
    .from(orders)
    .leftJoin(user, eq(user.id, orders.userId))
    .where(and(realPaidOrder(), isNotNull(orders.paidAt), between(orders.paidAt, from, to)))
    .groupBy(day, ref);
}

/** 파운딩 제작자가 된 날 × 유입 코드 */
async function selectedRows(from: string, to: string) {
  const day = kstDay(user.foundingSince);
  return db
    .select({ day, ref: user.signupRef, selected: count() })
    .from(user)
    .where(and(isNotNull(user.foundingSince), between(user.foundingSince, from, to)))
    .groupBy(day, user.signupRef);
}

/** 작품을 처음 전체 공개한 날 × 제작자 유입 코드: 첫 작품을 공개한 제작자 · 둘째 작품을 공개한 제작자 */
async function creatorRows(from: string, to: string) {
  const ranked = db
    .select({
      creatorId: characters.creatorId,
      publishedAt: characters.publishedAt,
      nth: sql<number>`row_number() over (partition by ${characters.creatorId} order by ${characters.publishedAt}, ${characters.id})`.as("nth"),
    })
    .from(characters)
    .where(and(isNotNull(characters.publishedAt), ne(characters.status, "deleted")))
    .as("ranked");
  const day = sql<string>`to_char(${ranked.publishedAt} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`;
  return db
    .select({
      day,
      ref: user.signupRef,
      newCreators: sql<number>`count(*) filter (where ${ranked.nth} = 1)`.mapWith(Number),
      secondWorks: sql<number>`count(*) filter (where ${ranked.nth} = 2)`.mapWith(Number),
    })
    .from(ranked)
    .innerJoin(user, eq(user.id, ranked.creatorId))
    .where(and(gte(ranked.publishedAt, startOf(from)), lt(ranked.publishedAt, startOf(shiftDay(to, 1))), lte(ranked.nth, 2)))
    .groupBy(day, user.signupRef);
}

/** 첫 공개 지원금을 준 날 × 제작자 유입 코드: 지원금을 받은 작품 수 */
async function grantRows(from: string, to: string) {
  const day = kstDay(creatorGrants.createdAt);
  return db
    .select({ day, ref: user.signupRef, grants: count() })
    .from(creatorGrants)
    .innerJoin(user, eq(user.id, creatorGrants.creatorId))
    .innerJoin(characters, eq(characters.id, creatorGrants.characterId))
    .where(and(eq(creatorGrants.kind, "first"), ne(characters.status, "deleted"), between(creatorGrants.createdAt, from, to)))
    .groupBy(day, user.signupRef);
}

/** 추천인 코드를 등록한 날 × 추천한 사람의 유입 코드 */
async function referralRows(from: string, to: string) {
  const day = kstDay(referrals.createdAt);
  return db
    .select({ day, ref: user.signupRef, referrals: count() })
    .from(referrals)
    .innerJoin(user, eq(user.id, referrals.referrerId))
    .where(between(referrals.createdAt, from, to))
    .groupBy(day, user.signupRef);
}

const EMPTY = { signups: 0, active3: 0, retained7: 0, firstPaid: 0, revenue: 0, selected: 0, newCreators: 0, secondWorks: 0, grants: 0, referrals: 0 };

/** from ~ to(한국 시간, 양 끝 포함)의 날짜 × 유입 코드 줄. 숫자가 모두 0인 줄은 내지 않는다 */
export async function marketingDaily(from: string, to: string): Promise<MarketingDailyRow[]> {
  const [cohort, payments, selected, creators, grants, referred] = await Promise.all([
    cohortRows(from, to),
    paymentRows(from, to),
    selectedRows(from, to),
    creatorRows(from, to),
    grantRows(from, to),
    referralRows(from, to),
  ]);
  const rows = new Map<string, MarketingDailyRow>();
  const at = ({ day, ref }: Key) => {
    const key = `${day}|${ref}`;
    const row = rows.get(key) ?? { day, ref, ...EMPTY };
    rows.set(key, row);
    return row;
  };
  for (const r of cohort) Object.assign(at(r), { signups: r.signups, active3: r.active3, retained7: r.retained7 });
  for (const r of payments) Object.assign(at(r), { firstPaid: r.firstPaid, revenue: r.revenue ?? 0 });
  for (const r of selected) at(r).selected = r.selected;
  for (const r of creators) Object.assign(at(r), { newCreators: r.newCreators, secondWorks: r.secondWorks });
  for (const r of grants) at(r).grants = r.grants;
  for (const r of referred) at(r).referrals = r.referrals;
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.ref.localeCompare(b.ref));
}
