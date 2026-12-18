import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { characters, comments, donations, financialEffects, notifications, user, workVersions } from "@/db/schema";
import { notBlockedUser, notBlockedWork } from "@/lib/access/blocks";
import { eligibleWork } from "@/lib/access/works";
import { DONATION_MAX, DONATION_MESSAGE_MAX, DONATION_MIN, POINT_NAME } from "@/lib/config";
import { donationRate } from "@/lib/creator-rates";
import { grantStars } from "@/lib/creator";
import { withJosa } from "@/lib/josa";
import { mobileGate } from "@/lib/mobile/auth/consent";
import { classify } from "@/lib/mobile/safety";
import { isSuspended } from "@/lib/moderation-options";
import { spendPoints, type Executor } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";

export const donationAmount = z.int().min(DONATION_MIN).max(DONATION_MAX);
export const donationMessage = z.string().trim().max(DONATION_MESSAGE_MAX).default("");
export class DonationError extends Error {}

export async function donationTarget(tx: Executor, userId: string, workId: string, version: number) {
  const [work] = await tx
    .select({
      creatorId: characters.creatorId,
      title: sql<string>`${workVersions.source}->>'name'`,
    })
    .from(characters)
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .where(
      and(
        eligibleWork(userId),
        eq(characters.visibility, "public"),
        eq(characters.id, workId),
        eq(workVersions.number, version),
      ),
    );
  if (!work || work.creatorId === userId || classify(work.title) !== "allow") throw new DonationError("unavailable");
  return work;
}

type Donation = {
  commandId: string;
  from: string;
  to: string;
  workId?: string;
  amount: number;
  message: string;
  mobile?: { version: number; consume: (tx: Executor) => Promise<void> };
};

/** 양쪽 지갑 → 작품 → 확인권 → 유료 사용·댓글·적립·알림. 오류 시 전체 롤백한다. */
export async function donateOnce(input: Donation, executor: Executor = db) {
  const { from, to, workId, commandId, mobile } = input;
  const amount = donationAmount.parse(input.amount);
  const message = donationMessage.parse(input.message);
  if (from === to) throw new DonationError("자기 자신에게는 후원할 수 없어요");
  const effectKey = "donation:" + z.uuid().parse(commandId).toLowerCase();
  return executor.transaction(async (tx) => {
    const people = await tx
      .select({
        id: user.id,
        name: user.name,
        image: user.image,
        grade: user.creatorGrade,
        prefs: user.notificationPrefs,
        pending: user.deletionRequestedAt,
        suspendedUntil: user.suspendedUntil,
        balance: user.points,
      })
      .from(user)
      .where(inArray(user.id, [from, to]))
      .orderBy(asc(user.id))
      .for("update");
    const buyer = people.find((row) => row.id === from);
    const target = people.find((row) => row.id === to);
    if (!buyer || !target || people.some((u) => u.pending || isSuspended(u)))
      throw new DonationError("후원할 수 없는 계정이에요");
    const [allowed] = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.id, to), notBlockedUser(from, to)));
    if (!allowed) throw new DonationError("차단 관계인 제작자에게는 후원할 수 없어요");
    const [work] = workId
      ? await tx
          .select({ id: characters.id, name: characters.name })
          .from(characters)
          .where(
            and(
              eq(characters.id, workId),
              eq(characters.creatorId, to),
              eq(characters.status, "published"),
              eq(characters.moderation, "ok"),
              notBlockedWork(from),
            ),
          )
          .for("update")
      : [];
    if (workId && !work) throw new DonationError("후원할 캐릭터를 찾을 수 없어요");
    if (mobile) {
      if (!workId || !work || (await mobileGate(tx, from)) || classify(message) !== "allow")
        throw new DonationError("restricted");
      const approved = await donationTarget(tx, from, workId, mobile.version);
      if (approved.creatorId !== to) throw new DonationError("unavailable");
      work.name = approved.title;
    }
    const [prior] = await tx
      .select({ donation: donations })
      .from(financialEffects)
      .leftJoin(donations, eq(donations.id, financialEffects.donationId))
      .where(eq(financialEffects.effectKey, effectKey));
    if (prior) {
      const saved = prior.donation;
      if (
        !saved ||
        saved.fromUserId !== from ||
        saved.toUserId !== to ||
        saved.amount !== amount ||
        saved.message !== message ||
        saved.characterId !== (workId ?? null)
      )
        throw new DonationError("key_conflict");
      return { donationId: saved.id, balance: buyer.balance, duplicate: true };
    }
    if (mobile) await mobile.consume(tx);
    if (!(await rateLimit("donation:" + from, 1, 10, 1, tx))) throw new DonationError("후원은 10초에 한 번만 할 수 있어요");
    const donationId = randomUUID();
    const label = work ? `'${work.name}' 후원` : `${target.name}님 후원`;
    const spent = await spendPoints(from, amount, "donation", label, { cashOnly: true, donationId }, tx);
    const stars = Math.floor((amount * Math.round(donationRate(target.grade) * 10_000)) / 10_000);
    await tx
      .insert(donations)
      .values({ id: donationId, fromUserId: from, toUserId: to, characterId: workId, amount, stars, message });
    if (workId) {
      await tx
        .insert(comments)
        .values({ characterId: workId, userId: from, content: message || "이 캐릭터를 응원해요!", donationAmount: amount });
      await tx
        .update(characters)
        .set({ commentCount: sql`${characters.commentCount}+1` })
        .where(eq(characters.id, workId));
    }
    const starTx = await grantStars(
      to,
      stars,
      "donation",
      `${buyer.name}님의 ${work ? `'${work.name}' ` : ""}후원`,
      workId,
      tx,
    );
    if (!starTx) throw new DonationError("후원을 처리할 수 없어요");
    await tx.insert(financialEffects).values({
      effectKey,
      userId: to,
      kind: "donation",
      amount: stars,
      donationId,
      sourceRef: donationId,
      starTx,
    });
    if (target.prefs.donation !== false)
      await tx.insert(notifications).values({
        userId: to,
        type: "donation",
        title: `${buyer.name}님이 ${amount.toLocaleString()}${POINT_NAME}을 후원했어요`.slice(0, 120),
        body: (message || (work ? `${withJosa(`'${work.name}'`, "을")} 응원해요` : "제작자님을 응원해요")).slice(0, 300),
        href: "/me/donations",
        imageUrl: buyer.image,
      });
    return { donationId, balance: spent.balance, duplicate: false };
  });
}
