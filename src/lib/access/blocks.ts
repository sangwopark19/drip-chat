import "server-only";
import { and, eq, sql, type SQLWrapper } from "drizzle-orm";
import { characters, chatRooms, contentBlocks, notifications, userBlocks } from "@/db/schema";
import type { Executor } from "@/lib/points";

export function notBlockedUser(viewer: string | SQLWrapper, other: string | SQLWrapper) {
  return sql`not exists (select 1 from ${userBlocks}
    where (${userBlocks.blockerId} = ${viewer} and ${userBlocks.blockedId} = ${other})
       or (${userBlocks.blockerId} = ${other} and ${userBlocks.blockedId} = ${viewer}))`;
}

/** 태그 차단은 탐색에만 적용한다. 계정과 작품 차단은 열람·발송에도 적용한다. */
export function notBlockedWork(viewer: string | SQLWrapper) {
  return and(
    notBlockedUser(viewer, characters.creatorId),
    sql`not exists (select 1 from ${contentBlocks}
      where ${contentBlocks.userId} = ${viewer} and ${contentBlocks.kind} = 'character'
        and ${contentBlocks.value} = ${characters.id}::text)`,
  )!;
}

export function notBlockedRoom(viewer: string) {
  return sql`exists (select 1 from ${characters}
      where ${characters.id} = ${chatRooms.characterId} and ${notBlockedWork(viewer)})`;
}

export async function canReadWork(db: Executor, userId: string, workId: string) {
  const [row] = await db
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.id, workId), notBlockedWork(userId)));
  return !!row;
}

export async function setBlock(db: Executor, userId: string, kind: "character" | "user", id: string, blocked: boolean) {
  if (kind === "user") {
    if (!id || id === userId) return false;
    if (blocked) {
      await db.insert(userBlocks).values({ blockerId: userId, blockedId: id }).onConflictDoNothing();
    } else {
      await db.delete(userBlocks).where(and(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, id)));
    }
  } else {
    if (blocked) {
      await db.insert(contentBlocks).values({ userId, kind, value: id }).onConflictDoNothing();
    } else {
      await db
        .delete(contentBlocks)
        .where(and(eq(contentBlocks.userId, userId), eq(contentBlocks.kind, kind), eq(contentBlocks.value, id)));
    }
  }
  return true;
}

/** 과거 웹 알림은 연결 주소에서 참조를 복원한다. 제목이나 본문에서 이름을 추정하지 않는다. */
export function visibleNotification(userId: string, href: string | SQLWrapper = notifications.href) {
  const path = sql`split_part(split_part(${href}, '?', 1), '#', 1)`;
  const target = sql`split_part(${path}, '/', 3)`;
  return sql`case
    when ${path} like '/character/%' then exists (
      select 1 from ${characters} where ${characters.id}::text = ${target} and ${notBlockedWork(userId)})
    when ${path} like '/creator/%' then ${notBlockedUser(userId, target)}
    when ${path} like '/chat/%' then exists (
      select 1 from ${chatRooms} where ${chatRooms.id}::text = ${target}
        and ${chatRooms.userId} = ${userId} and ${notBlockedRoom(userId)})
    else true end`;
}
