import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { searchLogs } from "@/db/schema";
import { rateLimit } from "@/lib/rate-limit";

/** 인기 검색어에 기록할 검색어 최대 길이 */
export const SEARCH_LOG_MAX_LENGTH = 30;
/** 인기 검색어 집계 기간(일) */
export const POPULAR_SEARCH_DAYS = 7;

/** 공백 정리: 앞뒤 공백 제거 + 연속 공백 하나로 */
export function normalizeQuery(raw: unknown) {
  return (typeof raw === "string" ? raw : "").replaceAll(/\s+/g, " ").trim();
}

/**
 * 검색어 기록. 빈 검색·너무 긴 검색은 남기지 않고,
 * 로그인 사용자는 바로 앞 검색과 같으면, 비로그인은 같은 IP·검색어가 10분 안에 반복되면 건너뛴다.
 * 실패해도 검색 화면에는 영향을 주지 않는다.
 */
export async function logSearch(query: string, userId: string | null, ip: string | null) {
  const q = normalizeQuery(query);
  if (!q || q.length > SEARCH_LOG_MAX_LENGTH) return;
  try {
    if (userId) {
      const [last] = await db
        .select({ query: searchLogs.query })
        .from(searchLogs)
        .where(eq(searchLogs.userId, userId))
        .orderBy(desc(searchLogs.createdAt))
        .limit(1);
      if (last && last.query.toLowerCase() === q.toLowerCase()) return;
      // 한 사용자가 인기 검색어를 밀어 올리지 못하게 시간당 기록 수를 제한한다.
      if (!(await rateLimit(`search-log:user:${userId}`, 30, 3600))) return;
    } else {
      if (!(await rateLimit(`search-log:anon:${ip ?? "unknown"}:${q.toLowerCase()}`, 1, 600))) return;
    }
    await db.insert(searchLogs).values({ query: q, userId });
  } catch (err) {
    console.error("[search] 검색어 기록 실패", err);
  }
}

/** 최근 7일 인기 검색어 (사람 수 기준). 한 글자이거나 자음·모음만 있는 검색어는 누를 뜻이 없어 뺀다 */
export async function popularSearches(limit = 10) {
  await connection();
  const since = new Date(Date.now() - POPULAR_SEARCH_DAYS * 86_400_000);
  const key = sql`lower(${searchLogs.query})`;
  const people = sql<number>`count(distinct coalesce(${searchLogs.userId}, ${searchLogs.id}::text))::int`;
  return db
    .select({ query: sql<string>`min(${searchLogs.query})`, count: people })
    .from(searchLogs)
    .where(and(gte(searchLogs.createdAt, since), sql`char_length(${searchLogs.query}) > 1`, sql`${searchLogs.query} !~ '^[ㄱ-ㆎ[:space:]]+$'`))
    .groupBy(key)
    .orderBy(desc(people), desc(sql`max(${searchLogs.createdAt})`))
    .limit(limit);
}
