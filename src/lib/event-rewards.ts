import "server-only";
import { and, desc, eq, isNull, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { pointTransactions, user } from "@/db/schema";
import { choiceFromDescription, findEvent, rewardDescription, rewardPhase, rewardsOf, type EventReward } from "@/lib/events";
import { liveEvents } from "@/lib/event-store";
import { mailEnabled } from "@/lib/mail";
import { isSuspended } from "@/lib/moderation-options";
import { notify } from "@/lib/notifications";
import { grantPoints } from "@/lib/points";

/*
 * 이벤트 페이지에서 계정당 한 번 받는 혜택 (lib/events.ts의 reward).
 * 새 테이블 없이 거래 내역(type event_reward, 설명 앞머리 = reward.label)으로 받은 계정과 인원을 센다.
 * 혜택마다 advisory lock을 잡고 받은 적, 인원, 기간을 다시 확인한 뒤 같은 트랜잭션에서 지급한다.
 */

const TX_TYPE = "event_reward";

export const ofReward = (reward: EventReward) =>
  and(eq(pointTransactions.type, TX_TYPE), like(pointTransactions.description, `${reward.label} (%`));

export type ClaimResult = "granted" | "claimed" | "closed" | "full" | "unverified" | "unavailable" | "invalid";

/** 이 계정이 받은 때. 안 받았으면 null */
export async function rewardClaimedAt(userId: string, reward: EventReward) {
  const [row] = await db
    .select({ at: pointTransactions.createdAt })
    .from(pointTransactions)
    .where(and(eq(pointTransactions.userId, userId), ofReward(reward)))
    .limit(1);
  return row?.at ?? null;
}

export async function rewardClaimCount(reward: EventReward) {
  const [row] = await db.select({ n: sql<number>`count(distinct ${pointTransactions.userId})::int` }).from(pointTransactions).where(ofReward(reward));
  return row?.n ?? 0;
}

export async function claimEventReward(userId: string, slug: string, choice: string, now = new Date()): Promise<ClaimResult> {
  const reward = findEvent(slug, now, await liveEvents())?.reward;
  if (!reward || !reward.choices.some((c) => c.value === choice)) return "invalid";
  if (rewardPhase(reward, now) !== "open") return "closed";
  const result = await db.transaction(async (tx): Promise<ClaimResult> => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`areun.event-reward.${reward.id}`}))`);
    const [owner] = await tx
      .select({ verified: user.emailVerified, suspendedUntil: user.suspendedUntil })
      .from(user)
      .where(and(eq(user.id, userId), isNull(user.deletionRequestedAt)))
      .for("update");
    if (!owner || isSuspended(owner, now)) return "unavailable";
    // 메일을 보낼 수 없는 환경(개발)에서는 인증을 요구하지 않는다. 충전 화면과 같은 기준이다(app/(main)/store).
    if (mailEnabled() && !owner.verified) return "unverified";
    const [mine] = await tx.select({ id: pointTransactions.id }).from(pointTransactions).where(and(eq(pointTransactions.userId, userId), ofReward(reward))).limit(1);
    if (mine) return "claimed";
    const [count] = await tx.select({ n: sql<number>`count(distinct ${pointTransactions.userId})::int` }).from(pointTransactions).where(ofReward(reward));
    if ((count?.n ?? 0) >= reward.cap) return "full";
    await grantPoints(userId, reward.amount, TX_TYPE, rewardDescription(reward, choice), { kind: reward.kind, expiresAt: reward.expiresAt }, tx);
    return "granted";
  });
  if (result === "granted") await notify(userId, { type: "reward", ...reward.notify });
  return result;
}

/** 관리자: 혜택마다 받은 계정 수, 고른 항목별 수, 최근 받은 사람 */
export async function eventRewardReport(limit = 200) {
  return Promise.all(
    rewardsOf(await liveEvents()).map(async ({ event, reward }) => {
      const rows = await db
        .select({ userId: pointTransactions.userId, name: user.name, description: pointTransactions.description, at: pointTransactions.createdAt })
        .from(pointTransactions)
        .leftJoin(user, eq(user.id, pointTransactions.userId))
        .where(ofReward(reward))
        .orderBy(desc(pointTransactions.createdAt))
        .limit(limit);
      const total = await rewardClaimCount(reward);
      const byChoice = reward.choices.map((c) => ({
        label: c.label,
        count: rows.filter((r) => choiceFromDescription(reward, r.description) === c.label).length,
      }));
      return {
        event: { slug: event.slug, title: event.title },
        reward: { id: reward.id, label: reward.label, amount: reward.amount, cap: reward.cap, closesAt: reward.closesAt },
        total,
        byChoice,
        recent: rows.map((r) => ({ userId: r.userId, name: r.name, choice: choiceFromDescription(reward, r.description), at: r.at })),
      };
    }),
  );
}
