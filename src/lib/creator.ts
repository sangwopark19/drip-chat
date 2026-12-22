import { and, eq, gte, inArray, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { characters, chatChargeReservations, creatorEarnings, follows, pointTransactions, starTransactions, user } from "@/db/schema";
import { publicLikeCount } from "@/lib/like-counts";
import { recordChatEffects } from "@/lib/store/earnings";
import { prepareChatSettlement } from "@/lib/chat/charge-recovery";
import { CREATOR_GRADES, creatorRate, gradeInfo, hasFoundingRateBonus, type CreatorGradeId } from "@/lib/creator-rates";
import { notify } from "@/lib/notifications";
import { shiftDay, type Executor } from "@/lib/points";

/*
 * 제작자 클럽과 수익(스타).
 * - 등급: 공개 캐릭터 수·유료 대화 수·팔로워 수를 모두 넘으면 오른다. 공식(오리지널) 등급은 운영자가 지정한다.
 * - 수익: 다른 사용자가 내 캐릭터와 대화하며 쓴 유료 드립 × 배분율(등급 + 단독 공개·신작·파운딩 가산)을 매일 정산한다.
 *
 * 등급표·배분율 계산은 lib/creator-rates.ts에 있다(화면·정책 문서에서도 쓴다).
 */

export {
  CREATOR_GRADES,
  creatorRate,
  donationRate,
  EXCLUSIVE_BONUS_RATE,
  EXCLUSIVE_NEW_BONUS_RATE,
  EXCLUSIVE_NEW_DAYS,
  FOUNDING_BONUS_RATE,
  gradeInfo,
  nextGrade,
  type CreatorGradeId,
} from "@/lib/creator-rates";

/** 거래 한 건의 유료 드립 몫 (차감은 음수, 환불은 양수) */
const paidPart = sql`(${pointTransactions.amount} - ${pointTransactions.bonusAmount})`;

/** 제작자 집계는 선차감 시각 기준이다. 연결 정보가 없는 기존 거래는 거래 시각을 그대로 쓴다. */
export const chatUsageAt = sql`coalesce(${pointTransactions.chatChargedAt}, ${pointTransactions.createdAt})`;

/**
 * 작품·이용자별로 먼저 상계한다. 기간 안에 환불만 있는 옛 거래가 다른 이용자나 새 대화의 사용분을 깎지 않게
 * 원거래 연결 여부도 구분한다. 등급과 지원금은 조회 순간의 미확정 차감을 제외하고, 일일 정산은 집계 전에 복구까지 마쳐야 한다.
 */
export function chatUsageByUser(filter: SQL | undefined) {
  // 잘린 답변의 길이·생각 몫만 돌려준 환불은 대화가 남아 있으므로 대화 수에서 빼지 않는다. 연결 정보가 없는 옛 환불은 모두 전액이다.
  const charge = alias(pointTransactions, "chat_charge");
  const undone = sql`${pointTransactions.type} = 'refund' and coalesce(-${charge.amount} <= ${pointTransactions.amount}, true)`;
  // 유료 몫을 모두 돌려받은 대화는 보너스만 쓴 대화와 같아서 유료 대화 수에서 뺀다. 보너스로 기본 값을 내고 유료로 낸 길이 몫만 돌려받을 때도 그렇다.
  const paidUndone = sql`${pointTransactions.type} = 'refund' and ${paidPart} > 0
    and coalesce(${charge.bonusAmount} - ${charge.amount} <= ${paidPart}, true)`;
  return db
    .select({
      characterId: pointTransactions.characterId,
      userId: pointTransactions.userId,
      paidSpent: sql<number>`greatest(-sum(${paidPart}), 0)`.as("paid_spent"),
      bonusSpent: sql<number>`greatest(-sum(${pointTransactions.bonusAmount}), 0)`.as("bonus_spent"),
      chats: sql<number>`count(*) filter (where ${pointTransactions.type} = 'chat')`.as("chats"),
      netChats: sql<number>`count(*) filter (where ${pointTransactions.type} = 'chat')
        - count(*) filter (where ${undone})`.as("net_chats"),
      paidChats: sql<number>`greatest(count(*) filter (where ${pointTransactions.type} = 'chat' and ${paidPart} < 0)
        - count(*) filter (where ${paidUndone}), 0)`.as("paid_chats"),
    })
    .from(pointTransactions)
    .leftJoin(chatChargeReservations, eq(chatChargeReservations.transactionId, pointTransactions.id))
    .leftJoin(charge, eq(charge.id, pointTransactions.chatChargeId))
    .where(and(inArray(pointTransactions.type, ["chat", "length", "refund"]), isNull(chatChargeReservations.transactionId), filter))
    .groupBy(pointTransactions.characterId, pointTransactions.userId, isNull(pointTransactions.chatChargeId))
    .as("chat_usage");
}

/**
 * 등급 기준이 되는 유료 대화 수: 다른 사용자가 전체 공개 중인 내 캐릭터와 대화하며 유료 드립을 쓴 횟수.
 * 수익 정산과 같은 거래 원장을 쓴다. 등급의 공개 캐릭터 수와 같이 링크 공개·비공개 캐릭터는 세지 않는다.
 * 내 대화, 보너스 드립만 쓴 대화, 드립을 쓰지 않은 대화(무료 모델·무제한 이용권)는 빠지고,
 * 응답 실패로 유료 드립을 돌려받은 대화도 뺀다. (characters.chatCount는 이 모두를 세는 단순 대화 수다)
 */
async function countPaidChats(userId: string) {
  const works = db.select({ id: characters.id }).from(characters)
    .where(and(eq(characters.creatorId, userId), eq(characters.status, "published"), eq(characters.visibility, "public")));
  const usage = chatUsageByUser(and(inArray(pointTransactions.characterId, works), ne(pointTransactions.userId, userId)));
  const [row] = await db.select({ value: sql<number>`coalesce(sum(${usage.paidChats}), 0)::int` }).from(usage);
  return row.value;
}

export async function creatorStats(userId: string) {
  const [[row], [f], paidChats] = await Promise.all([
    db
      .select({
        characters: sql<number>`count(*) filter (where ${characters.status} = 'published' and ${characters.visibility} = 'public')::int`,
        chats: sql<number>`coalesce(sum(${characters.chatCount}) filter (where ${characters.status} = 'published'), 0)::int`,
        likes: sql<number>`coalesce(sum(${publicLikeCount}), 0)::int`,
      })
      .from(characters)
      .where(eq(characters.creatorId, userId)),
    db.select({ value: sql<number>`count(*)::int` }).from(follows).where(eq(follows.followingId, userId)),
    countPaidChats(userId),
  ]);
  return {
    characters: row?.characters ?? 0,
    chats: row?.chats ?? 0,
    paidChats,
    likes: row?.likes ?? 0,
    followers: f?.value ?? 0,
  };
}

export function computeGrade(stats: { characters: number; paidChats: number; followers: number }): CreatorGradeId {
  let result: CreatorGradeId = "none";
  for (const g of CREATOR_GRADES) {
    if (g.id === "official" || g.id === "none") continue;
    if (stats.characters >= g.characters && stats.paidChats >= g.paidChats && stats.followers >= g.followers) result = g.id;
  }
  return result;
}

const order = (id: string) => CREATOR_GRADES.findIndex((g) => g.id === id);

/** 등급을 다시 계산한다. 공식 등급은 유지하고, 오르면 알림을 보낸다. 내려가지는 않는다. */
export async function refreshCreatorGrade(userId: string) {
  const [row] = await db.select({ grade: user.creatorGrade }).from(user).where(eq(user.id, userId));
  if (!row || row.grade === "official") return row?.grade ?? "none";
  const computed = computeGrade(await creatorStats(userId));
  if (order(computed) <= order(row.grade)) return row.grade;
  await db.update(user).set({ creatorGrade: computed }).where(eq(user.id, userId));
  await notify(userId, {
    type: "reward",
    title: `${gradeInfo(computed).label} 제작자가 되었어요`,
    body: "제작자 클럽에서 새 등급 혜택을 확인해 보세요.",
    href: "/creator-club",
  });
  return computed;
}

// ── 스타 지갑 ───────────────────────────────────────────────────────────

/** fan: 팬 유입 보상(내 초대 코드로 가입한 친구의 결제액 5%, lib/referrals.ts) */
export type StarTxType = "chat" | "donation" | "exchange" | "payout" | "refund" | "admin" | "fan";

export class InsufficientStarsError extends Error {}

export async function grantStars(
  userId: string,
  amount: number,
  type: StarTxType,
  description: string,
  characterId?: string | null,
  executor: Executor = db,
  orderId?: string,
) {
  if (amount <= 0) return;
  return executor.transaction(async (tx) => {
    const [row] = await tx
      .update(user)
      .set({ stars: sql`${user.stars} + ${amount}` })
      .where(eq(user.id, userId))
      .returning({ stars: user.stars });
    if (!row) return;
    const [entry] = await tx
      .insert(starTransactions)
      .values({ userId, amount, balanceAfter: row.stars, type, description, characterId: characterId ?? null, orderId })
      .returning({ id: starTransactions.id });
    return entry.id;
  });
}

export async function spendStars(userId: string, amount: number, type: StarTxType, description: string, executor: Executor = db) {
  return executor.transaction(async (tx) => {
    const [row] = await tx
      .update(user)
      .set({ stars: sql`${user.stars} - ${amount}` })
      .where(and(eq(user.id, userId), gte(user.stars, amount)))
      .returning({ stars: user.stars });
    if (!row) throw new InsufficientStarsError("플로린이 부족해요");
    await tx.insert(starTransactions).values({ userId, amount: -amount, balanceAfter: row.stars, type, description });
    return row.stars;
  });
}

// ── 일일 정산 ───────────────────────────────────────────────────────────

/**
 * 다른 이용자가 쓴 유료 크라운을 선차감일(KST)에 모아 플로린을 적립한다. 자정 뒤의 환불(과 정액제 전의 추가 차감)도 같은 날에 합산한다.
 * 대화 수(chats)는 기존대로 기본 차감 건만 센다.
 * (day, characterId) 기본키로 같은 날을 두 번 정산하지 않고, 기록과 적립을 한 트랜잭션으로 묶는다.
 */
export async function settleCreatorEarnings(day: string) {
  const start = new Date(`${day}T00:00:00+09:00`);
  const end = new Date(`${shiftDay(day, 1)}T00:00:00+09:00`);
  await prepareChatSettlement(end);
  const usage = chatUsageByUser(and(gte(chatUsageAt, start.toISOString()), lt(chatUsageAt, end.toISOString())));
  const rows = await db
    .select({
      characterId: characters.id,
      creatorId: characters.creatorId,
      name: characters.name,
      isExclusive: characters.isExclusive,
      publishedAt: characters.publishedAt,
      grade: user.creatorGrade,
      foundingStatus: user.foundingStatus,
      foundingCohort: user.foundingCohort,
      paidSpent: sql<number>`sum(${usage.paidSpent})::int`,
      bonusSpent: sql<number>`sum(${usage.bonusSpent})::int`,
      chats: sql<number>`sum(${usage.chats})::int`,
    })
    .from(usage)
    .innerJoin(characters, eq(characters.id, usage.characterId))
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(ne(usage.userId, characters.creatorId))
    .groupBy(
      characters.id, characters.creatorId, characters.name, characters.isExclusive, characters.publishedAt,
      user.creatorGrade, user.foundingStatus, user.foundingCohort,
    );

  let settled = 0;
  for (const r of rows) {
    const paidSpent = r.paidSpent;
    if (paidSpent <= 0 && r.chats === 0) continue;
    const founding = hasFoundingRateBonus(r.foundingStatus, r.foundingCohort);
    const rate = creatorRate({ grade: r.grade, isExclusive: r.isExclusive, publishedAt: r.publishedAt, founding, day });
    const stars = Math.floor(paidSpent * Math.round(rate * 10_000) / 10_000);
    const credited = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(creatorEarnings)
        .values({
          day,
          characterId: r.characterId,
          creatorId: r.creatorId,
          paidSpent,
          bonusSpent: r.bonusSpent,
          rateBp: Math.round(rate * 10_000),
          chats: r.chats,
          stars,
        })
        .onConflictDoNothing()
        .returning({ day: creatorEarnings.day });
      if (!inserted.length || stars <= 0) return false;
      const starTx = await grantStars(r.creatorId, stars, "chat", `${day} ${r.name} 대화 수익`, r.characterId, tx);
      if (!starTx) throw Error("제작자 지갑을 확인할 수 없습니다.");
      await recordChatEffects(tx, { starTx, userId: r.creatorId, characterId: r.characterId, stars, paidSpent, start, end });
      return true;
    });
    if (credited) settled++;
  }
  return { characters: rows.length, settled };
}
