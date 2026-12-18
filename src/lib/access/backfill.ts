import "server-only";
import { and, asc, count, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database } from "@/db";
import { characters, chatRooms, roomClassifications, workVersions } from "@/db/schema";
import { submitWork } from "./works";

// 처음 이행하는 작품만 대상으로 한다. 기존 반려·제한·대기 판을 덮어쓰지 않는다.
const pending = and(
  eq(characters.isAdult, false),
  eq(characters.status, "published"),
  eq(characters.reviewStatus, "approved"),
  eq(characters.moderation, "ok"),
  inArray(characters.visibility, ["public", "link"]),
  sql`not exists(select 1 from ${workVersions} where ${workVersions.workId} = ${characters.id})`,
);

export async function legacyCounts(db: Database) {
  const [works] = await db.select({ count: count() }).from(characters).where(pending);
  // 검토 대상 수만 제공한다. 개인 대화 내용·이용자 식별자를 관리 화면으로 보내지 않는다.
  const [rooms] = await db
    .select({
      unknown: sql<number>`count(*) filter (where ${roomClassifications.roomId} is null)::int`,
      adult: sql<number>`count(*) filter (where ${roomClassifications.adultSeen})::int`,
      memory: sql<number>`count(*) filter (where ${chatRooms.memoryBook} <> '' and ${roomClassifications.memoryDigest} is null
      and ${roomClassifications.adultSeen} is not true)::int`,
    })
    .from(chatRooms)
    .leftJoin(roomClassifications, eq(chatRooms.id, roomClassifications.roomId))
    .where(sql`${roomClassifications.adultSeen} is not false or ${roomClassifications.memoryDigest} is null`);
  return { works: works.count, ...rooms };
}

export async function stageLegacyWorks(db: Database, actor: string) {
  const works = await db
    .select({ id: characters.id, creator: characters.creatorId })
    .from(characters)
    .leftJoin(workVersions, eq(workVersions.workId, characters.id))
    .where(and(pending, isNull(workVersions.id)))
    .orderBy(asc(characters.id))
    .limit(50);
  let submitted = 0;
  for (const work of works) {
    try {
      const version = await submitWork(db, work.creator, work.id, { actor });
      if (version) submitted++;
    } catch (err) {
      if (!(err instanceof Error) || err.message !== "unavailable") throw err;
    }
  }
  return submitted;
}
