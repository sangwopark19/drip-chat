import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, likes, user } from "@/db/schema";
import type { Executor } from "@/lib/points";

/** 저장된 타인 좋아요 수에 현재 일반 회원인 제작자 본인의 좋아요(0 또는 1)를 더한다. */
const creatorLiked = sql`exists (
  select 1 from ${likes}
  inner join ${user} on ${user.id} = ${likes.userId}
  where ${likes.characterId} = ${characters.id}
    and ${likes.userId} = ${characters.creatorId}
    and ${user.role} <> 'admin'
)`;

export const publicLikeCount = sql<number>`(${characters.likeCount} + (${creatorLiked})::int)`;

/** 역할과 캐릭터를 잠근 상태에서 관심 목록과 타인 좋아요 수를 한 트랜잭션으로 갱신한다. */
export async function toggleCharacterLike(likerId: string, characterId: string) {
  return db.transaction(async (tx) => {
    const [liker] = await tx.select({ role: user.role }).from(user).where(eq(user.id, likerId)).for("no key update");
    const [character] = await tx
      .select({ creatorId: characters.creatorId })
      .from(characters)
      .where(eq(characters.id, characterId))
      .for("no key update");
    if (!liker || !character) return null;

    const removed = await tx
      .delete(likes)
      .where(and(eq(likes.userId, likerId), eq(likes.characterId, characterId)))
      .returning({ userId: likes.userId });
    const liked = removed.length === 0;
    const inserted = liked
      ? await tx.insert(likes).values({ userId: likerId, characterId }).onConflictDoNothing().returning({ userId: likes.userId })
      : [];
    const delta = liked ? inserted.length : -removed.length;
    if (delta && liker.role !== "admin" && likerId !== character.creatorId) {
      await tx
        .update(characters)
        .set({ likeCount: sql`greatest(${characters.likeCount} + ${delta}, 0)` })
        .where(eq(characters.id, characterId));
    }

    const [row] = await tx.select({ likeCount: publicLikeCount }).from(characters).where(eq(characters.id, characterId));
    return { liked, likeCount: row.likeCount };
  });
}

/** 관리자 권한이 바뀐 회원이 좋아요한 캐릭터의 타인 좋아요 수를 다시 센다. */
export async function recountLikesBy(likerId: string, executor: Executor) {
  // 토글이나 다른 권한 변경을 기다렸다면, 잠금을 잡은 뒤 최신 좋아요 행으로 다시 센다.
  const likedCharacters = inArray(
    characters.id,
    executor.select({ id: likes.characterId }).from(likes).where(eq(likes.userId, likerId)),
  );
  const works = await executor
    .select({ id: characters.id })
    .from(characters)
    .where(likedCharacters)
    .orderBy(characters.id)
    .for("no key update");
  if (!works.length) return 0;

  await executor
    .update(characters)
    .set({
      likeCount: sql`(
        select count(*)::int from ${likes}
        inner join ${user} on ${user.id} = ${likes.userId}
        where ${likes.characterId} = ${characters.id}
          and ${likes.userId} <> ${characters.creatorId}
          and ${user.role} <> 'admin'
      )`,
    })
    .where(likedCharacters);
  return works.length;
}
