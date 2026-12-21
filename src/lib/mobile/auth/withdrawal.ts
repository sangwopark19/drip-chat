import "server-only";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { withdrawalInfo, withdrawalInfoV2 } from "@areun/mobile-contracts";
import { companyEmail } from "@/components/legal/company";
import type { Database } from "@/db";
import { mobileTickets, orders, pointLots, session, storeOrders, user, userPasses } from "@/db/schema";
import type { Executor } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { beginWithdrawal, undoWithdrawal, withdrawalDeadline } from "@/lib/withdrawal";
import { checkCredential, password } from "./email";
import { digest, lockFamily, opaque, proof, revokeMobileSessions, type Principal } from "./session";

const purpose = z.enum(["withdrawal", "restore", "revoke_all"]);
const reason = z.string().trim().max(200).default("");
export const reauthCommand = z.strictObject({ purpose, reason });
export const reauth = reauthCommand.extend({ password });
export const confirmed = z.strictObject({ reauth: proof, reason });

function allowed(p: Principal, command: z.infer<typeof purpose>) {
  return Boolean(p.userId) && p.channel === "native" && p.scope === (command === "restore" ? "withdrawal" : "member");
}

export async function reauthenticate(db: Database, p: Principal, input: z.infer<typeof reauth>) {
  if (!p.userId || !allowed(p, input.purpose)) return null;
  if (!(await rateLimit("mobile:reauth:" + p.userId, 5, 600, 1, db))) return null;
  if (!(await checkCredential(db, { userId: p.userId }, input.password))) return null;
  return issueReauth(db, p, input);
}

export async function issueReauth(
  db: Database,
  p: Principal,
  input: z.output<typeof reauthCommand>,
  commandHash?: string,
) {
  if (!p.userId || !allowed(p, input.purpose)) return null;
  const ticket = opaque();
  const expiresAt = new Date(Date.now() + 300_000);
  return db.transaction(async (tx) => {
    if (!(await lockFamily(tx, p))) return null;
    await tx.insert(mobileTickets).values({
      userId: p.userId,
      family: p.familyId,
      purpose: "reauth",
      digest: digest(ticket),
      expiresAt,
      challenge: commandHash ?? digest(JSON.stringify([input.purpose, input.reason])),
      payload: {},
    });
    return { reauth: ticket, expiresAt };
  });
}

export async function accountCommand(
  db: Database,
  p: Principal,
  command: z.infer<typeof purpose>,
  input: z.infer<typeof confirmed>,
) {
  const userId = p.userId;
  if (!userId || !allowed(p, command)) return null;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ pending: user.deletionRequestedAt, suspended: user.suspendedUntil })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!row || !!row.pending !== (command === "restore") || (row.suspended && row.suspended > new Date())) return null;
    if (!(await lockFamily(tx, p))) return null;
    const now = new Date();
    const [ticket] = await tx
      .delete(mobileTickets)
      .where(
        and(
          eq(mobileTickets.purpose, "reauth"),
          eq(mobileTickets.family, p.familyId),
          eq(mobileTickets.userId, userId),
          eq(mobileTickets.digest, digest(input.reauth)),
          eq(mobileTickets.challenge, digest(JSON.stringify([command, input.reason]))),
          gt(mobileTickets.expiresAt, now),
          isNull(mobileTickets.consumedAt),
        ),
      )
      .returning({ id: mobileTickets.id });
    if (!ticket) return null;
    if (command === "withdrawal") {
      if (!(await beginWithdrawal(tx, userId, input.reason, now))) return null;
      return { requestedAt: now, deadline: withdrawalDeadline(now) };
    }
    if (command === "restore" && !(await undoWithdrawal(tx, userId, now))) return null;
    await tx.delete(session).where(eq(session.userId, userId));
    await revokeMobileSessions(tx, userId);
    return { signedOut: true };
  });
}

export async function withdrawalSummary(db: Executor, userId: string, includeStars: boolean) {
  const [owner] = await db
    .select({ requestedAt: user.deletionRequestedAt, stars: user.stars })
    .from(user)
    .where(eq(user.id, userId));
  if (!owner) return null;
  const now = new Date();
  const remaining = (kind: "paid" | "bonus" | "dev") =>
    sql<number>`coalesce(sum(${pointLots.remaining}) filter (
      where ${pointLots.kind} = ${kind} and (${pointLots.expiresAt} is null or ${pointLots.expiresAt} > now())
    ),0)`.mapWith(Number);
  const [wallet] = await db
    .select({
      paid: remaining("paid"),
      bonus: remaining("bonus"),
      dev: remaining("dev"),
      expired: sql<number>`coalesce(sum(
        ${pointLots.expiredRemaining} + case when ${pointLots.expiresAt} <= now() then ${pointLots.remaining} else 0 end
      ) filter (where ${pointLots.kind} = 'paid'),0)`.mapWith(Number),
    })
    .from(pointLots)
    .where(and(eq(pointLots.userId, userId), isNull(pointLots.lapsedAt)));
  const passes = await db
    .select({ kind: userPasses.kind, startsAt: userPasses.startsAt, expiresAt: userPasses.expiresAt })
    .from(userPasses)
    .where(and(eq(userPasses.userId, userId), isNull(userPasses.canceledAt), gt(userPasses.expiresAt, now)));
  const purchases = await db
    .select({ orderId: orders.id, state: orders.status, store: storeOrders.store })
    .from(orders)
    .leftJoin(storeOrders, eq(storeOrders.orderId, orders.id))
    .where(and(eq(orders.userId, userId), inArray(orders.status, ["paid", "pending"])))
    .orderBy(desc(orders.createdAt));
  const summary = {
    paid: wallet.paid,
    bonus: wallet.bonus,
    dev: wallet.dev,
    expired: wallet.expired,
    requestedAt: owner.requestedAt?.toISOString() ?? null,
    contactEmail: companyEmail() ?? "support@areun.ai",
    passes: passes.map(({ kind, startsAt, expiresAt }) => ({
      kind, startsAt: startsAt.toISOString(), expiresAt: expiresAt.toISOString(),
    })),
    deadline: withdrawalDeadline(owner.requestedAt ?? now).toISOString(),
    orders: purchases.map(({ orderId, state, store }) => ({ orderId, state, refundHelp: store ?? "support" })),
  };
  return includeStars ? withdrawalInfoV2.parse({ ...summary, stars: owner.stars }) : withdrawalInfo.parse(summary);
}
