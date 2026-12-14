/*
 * 캐릭터 좋아요 수(characters.like_count) 다시 세기.
 * 좋아요 수에는 제작자 본인과 관리자 계정의 좋아요를 세지 않는다(lib/discover.ts countsTowardStats, 토글은 lib/actions/social.ts).
 * 좋아요 토글은 누른 사람의 지금 권한으로 더하거나 빼므로, 권한이 바뀐 사람이 예전에 누른 좋아요를 그대로 두면
 * 해제할 때 세지 않은 좋아요를 빼거나(관리자 → 일반) 센 좋아요를 빼지 못한다(일반 → 관리자).
 * 그래서 권한을 바꿀 때 그 사람이 좋아요한 캐릭터를 같은 기준으로 다시 센다(lib/actions/admin-users.ts setUserRole).
 */
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, likes, user } from "@/db/schema";
import type { Executor } from "@/lib/points";

/** 그 캐릭터의 좋아요 중 좋아요 수에 세는 것 (제작자 본인·관리자 제외) */
const countedLikes = sql<number>`(
  select count(*)::int from ${likes}
  inner join ${user} on ${user.id} = ${likes.userId}
  where ${likes.characterId} = ${characters.id}
    and ${likes.userId} <> ${characters.creatorId}
    and ${user.role} <> 'admin'
)`;

/** likerId가 좋아요한 캐릭터들의 좋아요 수를 다시 센다. 다시 센 캐릭터 수를 돌려준다 */
export async function recountLikesBy(likerId: string, executor: Executor = db) {
  const rows = await executor
    .update(characters)
    .set({ likeCount: countedLikes })
    .where(inArray(characters.id, executor.select({ id: likes.characterId }).from(likes).where(eq(likes.userId, likerId))))
    .returning({ id: characters.id });
  return rows.length;
}
