import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { StoreContext } from "./orders";
import { financialEffects, mobileTickets, payoutRequests, starTransactions, user } from "@/db/schema";
import { PAYOUT_MIN_STARS } from "@/lib/config";
import { identityVerifiedSql } from "@/lib/identity/sql";
import { mobileGate } from "@/lib/mobile/auth/consent";
import { digest, lockFamily, opaque, proof, type Principal } from "@/lib/mobile/auth/session";
import { classify } from "@/lib/mobile/safety";
import { createPayoutRequest } from "@/lib/payout-requests";
import { payoutWithholding } from "@/lib/payouts";
import { getWallet, type Executor } from "@/lib/points";
import { donateOnce, donationAmount, DonationError, donationMessage, donationTarget } from "./donations";

const donation = z.strictObject({
  type: z.literal("donation"),
  workId: z.uuid(),
  version: z.int().positive(),
  amount: donationAmount,
  message: donationMessage.refine((value) => classify(value) === "allow"),
});
const payout = z.strictObject({ type: z.literal("payout"), stars: z.int().min(PAYOUT_MIN_STARS).max(2_147_483_647) });
const intent = z.discriminatedUnion("type", [donation, payout]);
type Intent = z.infer<typeof intent>;
const ticket = z.strictObject({ confirmRef: proof });
const payoutTicket = ticket.extend({ reauth: proof });
const challenge = (i: Intent) => digest(JSON.stringify(i));

export async function earnings(userId: string, context: StoreContext) {
  const { db } = context;
  const [row] = await db
    .select({ stars: user.stars, grade: user.creatorGrade, verified: identityVerifiedSql })
    .from(user)
    .where(eq(user.id, userId));
  if (!row) throw new DonationError("unavailable");
  const month = sql<string>`to_char(${starTransactions.createdAt} at time zone 'Asia/Seoul','YYYY-MM')`;
  const monthly = await db
    .select({
      month,
      kind: starTransactions.type,
      amount: sql<number>`sum(${starTransactions.amount})::int`,
    })
    .from(starTransactions)
    .where(eq(starTransactions.userId, userId))
    .groupBy(month, starTransactions.type)
    .orderBy(desc(month))
    .limit(72);
  const history = await db
    .select({
      id: payoutRequests.id,
      stars: payoutRequests.stars,
      net: payoutRequests.net,
      state: payoutRequests.status,
      at: payoutRequests.createdAt,
    })
    .from(payoutRequests)
    .where(eq(payoutRequests.userId, userId))
    .orderBy(desc(payoutRequests.createdAt))
    .limit(12);
  // 수익은 계정 단위로 집계한다. 작품 식별자·제목·수익 설명이나 운영자 메모는 제공하지 않는다.
  const canApply = row.grade !== "none" && row.verified && !(await mobileGate(db, userId, undefined, 19));
  return { stars: row.stars, monthly, history, canApply, mock: context.mode === "mock" };
}

export async function confirmIntent(p: Principal, body: unknown, context: StoreContext) {
  const { db } = context;
  if (!p.userId) throw new DonationError("restricted");
  const input = intent.parse(body);
  const userId = p.userId;
  const confirmRef = opaque();
  const expiresAt = new Date(Date.now() + 60_000);
  let details;
  if (input.type === "donation") {
    if (await mobileGate(db, userId)) throw new DonationError("restricted");
    const target = await donationTarget(db, userId, input.workId, input.version);
    const wallet = await getWallet(userId, db);
    if (wallet.paid < input.amount) throw new DonationError("insufficient_balance");
    details = { title: target.title, amount: input.amount, balance: wallet.paid, message: input.message };
  } else {
    const summary = await earnings(userId, context);
    if (!summary.canApply || summary.stars < input.stars) throw new DonationError("restricted");
    details = { amount: input.stars, balance: summary.stars, ...payoutWithholding(input.stars) };
  }
  await db.insert(mobileTickets).values({
    userId,
    family: p.familyId,
    purpose: "confirmation",
    digest: digest(confirmRef),
    challenge: challenge(input),
    expiresAt,
    payload: {},
  });
  return { confirmRef, expiresAt, reason: digest(confirmRef), ...details };
}

async function consume(tx: Executor, p: Principal, input: Intent, ref: string, reauth?: string) {
  if (!p.userId || !(await lockFamily(tx, p))) throw new DonationError("restricted");
  const filter = and(
    eq(mobileTickets.family, p.familyId),
    eq(mobileTickets.userId, p.userId),
    isNull(mobileTickets.consumedAt),
    gt(mobileTickets.expiresAt, new Date()),
  );
  const [issued] = await tx
    .delete(mobileTickets)
    .where(
      and(
        filter,
        eq(mobileTickets.purpose, "confirmation"),
        eq(mobileTickets.digest, digest(ref)),
        eq(mobileTickets.challenge, challenge(input)),
      ),
    )
    .returning({ id: mobileTickets.id });
  if (!issued) throw new DonationError("expired_ticket");
  if (input.type === "payout") {
    if (!reauth) throw new DonationError("restricted");
    const [check] = await tx
      .delete(mobileTickets)
      .where(
        and(
          filter,
          eq(mobileTickets.purpose, "reauth"),
          eq(mobileTickets.digest, digest(reauth)),
          eq(mobileTickets.challenge, digest(JSON.stringify(["payout", digest(ref)]))),
        ),
      )
      .returning({ id: mobileTickets.id });
    if (!check) throw new DonationError("expired_ticket");
  }
}

export async function commitDonation(p: Principal, commandId: string, body: unknown, context: StoreContext) {
  const { db } = context;
  if (!p.userId) throw new DonationError("restricted");
  const { confirmRef, ...i } = donation.extend(ticket.shape).parse(body);
  const { creatorId } = await donationTarget(db, p.userId, i.workId, i.version);
  const { donationId, balance } = await donateOnce(
    {
      commandId,
      from: p.userId,
      to: creatorId,
      workId: i.workId,
      amount: i.amount,
      message: i.message,
      mobile: { version: i.version, consume: (tx) => consume(tx, p, i, confirmRef) },
    },
    db,
  );
  return { donationId, balance };
}

export async function commitPayout(p: Principal, commandId: string, body: unknown, context: StoreContext) {
  const { db } = context;
  const userId = p.userId;
  if (!userId) throw new DonationError("restricted");
  const { confirmRef, reauth, ...i } = payout.extend(payoutTicket.shape).parse(body);
  const effectKey = "payout:" + commandId.toLowerCase();
  return db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    if (await mobileGate(tx, userId, undefined, 19)) throw new DonationError("restricted");
    const [prior] = await tx.select().from(financialEffects).where(eq(financialEffects.effectKey, effectKey));
    if (prior) {
      if (prior.userId !== userId || prior.amount !== -i.stars) throw new DonationError("key_conflict");
      return { payoutId: prior.sourceRef, ...payoutWithholding(i.stars) };
    }
    await consume(tx, p, i, confirmRef, reauth);
    const payoutId = randomUUID();
    const result = await createPayoutRequest(
      userId,
      i.stars,
      context.mode === "live" ? "앱 정산 신청" : "모의 정산",
      tx,
      payoutId,
    );
    if (!result.ok) throw new DonationError("restricted");
    await tx
      .insert(financialEffects)
      .values({ effectKey, userId, kind: "payout", amount: -i.stars, sourceRef: payoutId });
    return { payoutId, ...payoutWithholding(i.stars) };
  });
}
