import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { pointLots, user } from "@/db/schema";
import { choiceFromSource, findEvent, openChoices, rewardSource, rewardDescription, rewardPhase, rewardsOf, type EventReward } from "@/lib/events";
import { mailEnabled } from "@/lib/mail";
import { isSuspended } from "@/lib/moderation-options";
import { notify } from "@/lib/notifications";
import { liveEvents, lockEvents } from "@/lib/event-catalog";
import { grantPoints, type Executor } from "@/lib/points";

/*
 * 이벤트 페이지에서 계정당 한 번 받는 혜택 (lib/events.ts의 reward).
 * 잔여량이나 만료 여부와 무관하게 지급 당시의 묶음으로 수령을 확인한다.
 * 혜택마다 advisory lock을 잡고 받은 적, 인원, 기간을 다시 확인한 뒤 같은 트랜잭션에서 지급한다.
 */

const TX_TYPE = "event_reward";

export const ofReward = (reward: EventReward) => sql`starts_with(${pointLots.source}, ${rewardSource(reward)})`;

export type ClaimResult = "granted" | "claimed" | "closed" | "full" | "unverified" | "unavailable" | "invalid";

/** 이 계정이 받은 때. 안 받았으면 null */
export async function rewardClaimedAt(userId: string, reward: EventReward) {
  const [row] = await db
    .select({ at: pointLots.createdAt })
    .from(pointLots)
    .where(and(eq(pointLots.userId, userId), ofReward(reward)))
    .limit(1);
  return row?.at ?? null;
}

export async function rewardClaimCount(reward: EventReward, tx: Executor = db) {
  const [row] = await tx.select({ n: sql<number>`count(distinct ${pointLots.userId})::int` }).from(pointLots).where(ofReward(reward));
  return row?.n ?? 0;
}

export async function claimEventReward(userId: string, slug: string, choice: string, at?: Date): Promise<ClaimResult> {
  const result = await db.transaction(async (tx): Promise<Exclude<ClaimResult, "granted"> | EventReward> => {
    await lockEvents(tx, "claim");
    const reward = findEvent(slug, at ?? new Date(), await liveEvents(tx))?.reward;
    if (!reward || !reward.choices.some((c) => c.value === choice)) return "invalid";
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`areun.event-reward.${reward.id}`}))`);
    const [owner] = await tx
      .select({ verified: user.emailVerified, suspendedUntil: user.suspendedUntil })
      .from(user)
      .where(and(eq(user.id, userId), isNull(user.deletionRequestedAt)))
      .for("update");
    const now = at ?? new Date();
    if (rewardPhase(reward, now) !== "open" || !openChoices(reward, now).some((c) => c.value === choice)) return "closed";
    if (!owner || isSuspended(owner, now)) return "unavailable";
    // 메일을 보낼 수 없는 환경(개발)에서는 인증을 요구하지 않는다. 충전 화면과 같은 기준이다(app/(main)/store).
    if (mailEnabled() && !owner.verified) return "unverified";
    const [mine] = await tx.select({ id: pointLots.id }).from(pointLots).where(and(eq(pointLots.userId, userId), ofReward(reward))).limit(1);
    if (mine) return "claimed";
    if ((await rewardClaimCount(reward, tx)) >= reward.cap) return "full";
    await grantPoints(userId, reward.amount, TX_TYPE, rewardDescription(reward, choice), { kind: reward.kind, expiresAt: reward.expiresAt, eventSource: rewardSource(reward, choice) }, tx);
    return reward;
  });
  if (typeof result === "string") return result;
  await notify(userId, { type: "reward", ...result.notify });
  return "granted";
}

/** 관리자: 혜택마다 받은 계정 수, 고른 항목별 수, 최근 받은 사람 */
export async function eventRewardReport(limit = 200) {
  return Promise.all(
    rewardsOf(await liveEvents()).map(async ({ event, reward }) => {
      const rows = await db
        .select({ userId: pointLots.userId, name: user.name, source: pointLots.source, at: pointLots.createdAt })
        .from(pointLots)
        .leftJoin(user, eq(user.id, pointLots.userId))
        .where(ofReward(reward))
        .orderBy(desc(pointLots.createdAt));
      const total = rows.length;
      const byChoice = reward.choices.map((c) => ({
        label: c.label,
        count: rows.filter((r) => choiceFromSource(reward, r.source) === c.label).length,
      }));
      return {
        event: { slug: event.slug, title: event.title },
        reward: { id: reward.id, label: reward.label, amount: reward.amount, cap: reward.cap, closesAt: reward.closesAt },
        total,
        byChoice,
        recent: rows.slice(0, limit).map((r) => ({ userId: r.userId, name: r.name, choice: choiceFromSource(reward, r.source), at: r.at })),
      };
    }),
  );
}
