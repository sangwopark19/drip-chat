import "server-only";
import { and, eq } from "drizzle-orm";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { db } from "@/db";
import { account, appleLoginState, session, user } from "@/db/schema";
import { revokeMobileSessions } from "./session";

const issuer = "https://appleid.apple.com";
const remoteKeys = createRemoteJWKSet(new URL(issuer + "/auth/keys"), { timeoutDuration: 5000 });
const event = z.object({
  type: z.enum(["email-disabled", "email-enabled", "consent-revoked", "account-deleted", "account-delete"]),
  sub: z.string().min(1).max(255),
  event_time: z.int().positive(),
});

// https://developer.apple.com/documentation/signinwithapple/processing-changes-for-sign-in-with-apple-accounts
export async function readAppleEvent(signed: string, clientId: string, keys: JWTVerifyGetKey = remoteKeys) {
  const { payload } = await jwtVerify(signed, keys, {
    algorithms: ["RS256"],
    audience: [clientId, "ai.areun.mobile"],
    issuer,
    requiredClaims: ["iat", "jti", "events"],
    clockTolerance: 60,
    maxTokenAge: "7d",
  });
  z.string().min(1).parse(payload.jti);
  const data = event.parse(typeof payload.events === "string" ? JSON.parse(payload.events) : payload.events);
  const when = new Date(data.event_time < 1e12 ? data.event_time * 1000 : data.event_time);
  if (!Number.isFinite(+when) || +when > (payload.iat! + 60) * 1000) throw Error("event");
  return { subject: data.sub, type: data.type, when };
}

export async function applyAppleEvent(input: Awaited<ReturnType<typeof readAppleEvent>>) {
  const { subject, when, type } = input;
  return db.transaction(async (tx) => {
    const matches = await tx
      .select({ id: account.id, userId: account.userId })
      .from(account)
      .where(and(eq(account.providerId, "apple"), eq(account.accountId, subject)))
      .limit(2);
    if (!matches.length) return;
    if (matches.length !== 1) throw Error("ambiguous");
    const { id, userId } = matches[0];
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const [link] = await tx
      .select({ updated: account.updatedAt })
      .from(account)
      .where(
        and(
          eq(account.id, id),
          eq(account.userId, userId),
          eq(account.providerId, "apple"),
          eq(account.accountId, subject),
        ),
      )
      .for("update");
    if (!link) return;
    await tx.insert(appleLoginState).values({ account: id }).onConflictDoNothing();
    const [state] = await tx.select().from(appleLoginState).where(eq(appleLoginState.account, id)).for("update");
    if (state.deleted) return;
    if (type === "email-disabled" || type === "email-enabled") {
      if (state.relayUpdated && state.relayUpdated >= when) return;
      await tx
        .update(appleLoginState)
        .set({ relayDisabled: type === "email-disabled" ? when : null, relayUpdated: when })
        .where(eq(appleLoginState.account, id));
      return;
    }
    const deleted = type === "account-deleted" || type === "account-delete";
    // 늦게 도착한 과거 해지가 이후 다시 승인한 자격을 무효화하지 않게 한다.
    if (
      !deleted &&
      ((state.revoked && state.revoked >= when) || Math.floor(+link.updated / 1000) > Math.floor(+when / 1000))
    )
      return;
    await tx
      .update(appleLoginState)
      .set({
        revoked: when,
        ...(deleted ? { deleted: when, relayDisabled: when, relayUpdated: when } : {}),
      })
      .where(eq(appleLoginState.account, id));
    await tx
      .update(account)
      .set({
        accessToken: null,
        refreshToken: null,
        idToken: null,
        accessTokenExpiresAt: null,
        refreshTokenExpiresAt: null,
      })
      .where(eq(account.id, id));
    await tx.delete(session).where(eq(session.userId, userId));
    await revokeMobileSessions(tx, userId);
  });
}

// 릴레이가 막힌 가리기 이메일로는 보내지 않는다. 본인 계정의 다른 로그인 메일은 그대로 유지한다.
export async function appleRelayDisabled(address: string) {
  if (!address.toLowerCase().endsWith("@privaterelay.appleid.com") || process.env.MOBILE_AUTH_ENABLED !== "true")
    return false;
  const rows = await db
    .select({ stopped: appleLoginState.relayDisabled })
    .from(user)
    .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "apple")))
    .innerJoin(appleLoginState, eq(appleLoginState.account, account.id))
    .where(eq(user.email, address.trim().toLowerCase()));
  return rows.some((row) => !!row.stopped);
}
