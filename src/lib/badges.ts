import { ordinaryRoom } from "@/lib/chat/room-mode";
import { and, count, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, chatRooms, checkIns, donations, follows, imageGenerations, messages, personas, userBadges } from "@/db/schema";
import { BADGES, findBadge, type BadgeTrigger } from "@/lib/badge-catalog";
import { notify } from "@/lib/notifications";
import { kstDay, shiftDay } from "@/lib/points";

/*
 * 업적 배지. 행동(trigger)이 일어난 뒤 관련 배지만 조건을 확인해 지급한다.
 * 지급 확인은 본 작업 뒤(after)에서 돌려 응답을 늦추지 않는다.
 */

export { BADGES, findBadge, type Badge, type BadgeTrigger } from "@/lib/badge-catalog";

async function streakDays(userId: string) {
  const rows = await db
    .select({ day: checkIns.day })
    .from(checkIns)
    .where(eq(checkIns.userId, userId))
    .orderBy(sql`${checkIns.day} desc`)
    .limit(40);
  const days = new Set(rows.map((r) => r.day));
  let streak = 0;
  for (let d = kstDay(); days.has(d); d = shiftDay(d, -1)) streak++;
  return streak;
}

/** 배지 조건 확인용 지표. 필요한 것만 계산한다. */
const METRICS: Record<string, (userId: string) => Promise<number>> = {
  sentMessages: async (userId) => {
    const [r] = await db
      .select({ value: count() })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(
        and(
          ordinaryRoom, eq(chatRooms.userId, userId),
          eq(messages.role, "user"),
          // 분기로 복사된 지난 메시지(원래 시각 유지)는 새 방이 만들어지기 전 시각이라 빼고 센다.
          sql`${messages.createdAt} >= ${chatRooms.createdAt}`,
        ),
      );
    return r?.value ?? 0;
  },
  publicCharacters: async (userId) => {
    const [r] = await db
      .select({ value: count() })
      .from(characters)
      .where(and(eq(characters.creatorId, userId), eq(characters.status, "published")));
    return r?.value ?? 0;
  },
  followers: async (userId) => {
    const [r] = await db.select({ value: count() }).from(follows).where(eq(follows.followingId, userId));
    return r?.value ?? 0;
  },
  streak: streakDays,
  donated: async (userId) => {
    const [r] = await db
      .select({ value: sql<number>`coalesce(sum(${donations.amount}), 0)::int` })
      .from(donations)
      .where(eq(donations.fromUserId, userId));
    return r?.value ?? 0;
  },
  likesReceived: async (userId) => {
    const [r] = await db
      .select({ value: sql<number>`coalesce(sum(${characters.likeCount}), 0)::int` })
      .from(characters)
      .where(eq(characters.creatorId, userId));
    return r?.value ?? 0;
  },
  images: async (userId) => {
    const [r] = await db.select({ value: count() }).from(imageGenerations).where(eq(imageGenerations.userId, userId));
    return r?.value ?? 0;
  },
  personas: async (userId) => {
    const [r] = await db.select({ value: count() }).from(personas).where(eq(personas.userId, userId));
    return r?.value ?? 0;
  },
};

const RULES: Record<string, { metric: keyof typeof METRICS; min: number }> = {
  first_chat: { metric: "sentMessages", min: 1 },
  chat_100: { metric: "sentMessages", min: 100 },
  chat_1000: { metric: "sentMessages", min: 1000 },
  first_character: { metric: "publicCharacters", min: 1 },
  characters_10: { metric: "publicCharacters", min: 10 },
  followers_10: { metric: "followers", min: 10 },
  followers_100: { metric: "followers", min: 100 },
  followers_1000: { metric: "followers", min: 1000 },
  streak_7: { metric: "streak", min: 7 },
  streak_30: { metric: "streak", min: 30 },
  first_donation: { metric: "donated", min: 1 },
  patron: { metric: "donated", min: 1000 },
  loved_100: { metric: "likesReceived", min: 100 },
  first_image: { metric: "images", min: 1 },
  persona_3: { metric: "personas", min: 3 },
};

export async function awardBadge(userId: string, badgeId: string) {
  const badge = findBadge(badgeId);
  if (!badge) return false;
  const inserted = await db.insert(userBadges).values({ userId, badgeId }).onConflictDoNothing().returning();
  if (!inserted.length) return false;
  await notify(userId, {
    type: "reward",
    title: `${badge.emoji} '${badge.name}' 배지를 받았어요`,
    body: badge.description,
    href: "/badges",
  });
  return true;
}

/** trigger와 관련된 배지 중 아직 없는 것의 조건을 확인해 지급한다. 실패는 무시한다. */
export async function checkBadges(userId: string, trigger: BadgeTrigger) {
  try {
    const candidates = BADGES.filter((b) => b.trigger === trigger);
    if (!candidates.length) return;
    const owned = new Set(
      (await db.select({ id: userBadges.badgeId }).from(userBadges).where(eq(userBadges.userId, userId))).map((r) => r.id),
    );
    const cache = new Map<string, number>();
    for (const badge of candidates) {
      if (owned.has(badge.id)) continue;
      const rule = RULES[badge.id];
      if (!rule) {
        await awardBadge(userId, badge.id);
        continue;
      }
      if (!cache.has(rule.metric)) cache.set(rule.metric, await METRICS[rule.metric](userId));
      if ((cache.get(rule.metric) ?? 0) >= rule.min) await awardBadge(userId, badge.id);
    }
  } catch (err) {
    console.error("[badges]", err);
  }
}
