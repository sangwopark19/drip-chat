import "server-only";
import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { fullAge } from "@/components/me/limits";
import type { Database } from "@/db";
import { account, identityVerifications as checks, mobileTickets as tickets, user } from "@/db/schema";
import { identityHashOf } from "@/lib/identity/hash";
import { decideVerificationOutcome } from "@/lib/identity/policy";
import { kstDay, type Executor } from "@/lib/points";
import { SOCIAL_PROVIDERS } from "@/lib/social-auth-shared";
import { activeIdentityProvider } from "@/lib/identity/providers";
import type { ProviderResult } from "@/lib/identity/types";
import { minimumAge, saveVerifiedAge } from "./consent";
import { identityPurpose, takeRemote } from "./browser";
import { digest, lockFamily, nonce, opaque, proof, type Principal, upgradeGuest } from "./session";

const provider = z.enum(SOCIAL_PROVIDERS);
const verifier = z.string().regex(/^[a-zA-Z0-9._~-]{43,128}$/);
export const oauthStart = z.strictObject({ provider, challenge: proof, state: nonce });
export const oauthDecision = z.strictObject({ flow: proof, provider, decision: z.enum(["approve", "cancel"]) });
export const oauthExchange = z.strictObject({ flow: proof, code: proof, verifier, state: nonce });
export const identityStart = z.strictObject({ purpose: identityPurpose, challenge: proof });
export const identityComplete = z.strictObject({
  verifier,
  decision: z.enum(["approve", "cancel"]),
  code: proof.optional(),
  state: nonce.optional(),
});

// 이 어댑터는 격리 DB에 명시적으로 생성한 합성 신원만 찾는다. 사용자 ID·메일·본인확인 결과는 요청에서 받지 않는다.
function localOnly(p: Principal) {
  return (
    p.channel === "native" &&
    p.realm === "dev" &&
    !process.env.DATABASE_URL &&
    process.env.NODE_ENV !== "production" &&
    (process.env.PGLITE_DIR === "memory://" || process.env.PGLITE_DIR === ".data/mobile-dev")
  );
}
const current = (p: Principal, flow: string) =>
  and(
    eq(tickets.family, p.familyId),
    eq(tickets.digest, digest(flow)),
    gt(tickets.expiresAt, new Date()),
    isNull(tickets.consumedAt),
  );

export async function startSocial(db: Database, p: Principal, input: z.infer<typeof oauthStart>) {
  if (!localOnly(p) || p.scope !== "guest") return null;
  const flow = opaque(),
    expiresAt = new Date(Date.now() + 600_000);
  await db.insert(tickets).values({
    purpose: "login",
    family: p.familyId,
    digest: digest(flow),
    challenge: input.challenge,
    expiresAt,
    payload: { provider: input.provider, state: input.state },
  });
  return { flow, expiresAt, simulation: true };
}

export async function simulateSocial(db: Database, p: Principal, input: z.infer<typeof oauthDecision>) {
  if (!localOnly(p) || p.scope !== "guest") return null;
  return db.transaction(async (tx) => {
    if (!(await lockFamily(tx, p))) return null;
    const [login] = await tx
      .delete(tickets)
      .where(and(current(p, input.flow), eq(tickets.purpose, "login")))
      .returning();
    if (!login || login.payload.provider !== input.provider) return null;
    if (input.decision === "cancel") return { cancelled: true };
    const identities = await tx
      .select({ userId: account.userId })
      .from(account)
      .where(and(eq(account.providerId, "mock:" + input.provider), eq(account.accountId, "local-reader")))
      .limit(2);
    if (identities.length !== 1) return null;
    const code = opaque();
    await tx.insert(tickets).values({
      purpose: "callback",
      family: p.familyId,
      digest: digest(code),
      userId: identities[0].userId,
      challenge: login.challenge,
      expiresAt: new Date(Date.now() + 60_000),
      payload: { ...login.payload, flowHash: login.digest },
    });
    return { code, state: login.payload.state };
  });
}

export async function exchangeSocial(db: Database, p: Principal, input: z.infer<typeof oauthExchange>) {
  if (!localOnly(p) || p.scope !== "guest") return null;
  return db.transaction(async (tx) => {
    const [ticket] = await tx
      .select()
      .from(tickets)
      .where(and(current(p, input.code), eq(tickets.purpose, "callback")));
    if (
      !ticket?.userId ||
      ticket.challenge !== digest(input.verifier) ||
      ticket.payload.state !== input.state ||
      ticket.payload.flowHash !== digest(input.flow)
    )
      return null;
    // 계정 → 설치 → 세션 순으로 잠근다. 세대 전환 시 동시 교환 요청의 모든 예전 티켓도 무효화된다.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, ticket.userId)).for("update");
    if (!(await lockFamily(tx, p))) return null;
    const [used] = await tx
      .delete(tickets)
      .where(and(current(p, input.code), eq(tickets.id, ticket.id)))
      .returning();
    if (!used) return null;
    const linked = await tx
      .select({ id: account.id })
      .from(account)
      .where(
        and(
          eq(account.providerId, "mock:" + ticket.payload.provider),
          eq(account.accountId, "local-reader"),
          eq(account.userId, ticket.userId),
        ),
      )
      .for("share");
    return linked.length === 1 ? upgradeGuest(tx, p, ticket.userId) : null;
  });
}

export async function startIdentity(db: Database, p: Principal, input: z.infer<typeof identityStart>) {
  if (!localOnly(p) || p.scope !== "member" || !p.userId) return null;
  const flow = opaque(),
    expiresAt = new Date(Date.now() + 600_000);
  await db.insert(tickets).values({
    purpose: "identity",
    family: p.familyId,
    userId: p.userId,
    digest: digest(flow),
    challenge: input.challenge,
    expiresAt,
    payload: { purpose: input.purpose },
  });
  return { flow, expiresAt, simulation: true };
}

async function localIdentity(tx: Executor, userId: string) {
  const [fixture] = await tx
    .select({ subject: account.accountId })
    .from(account)
    .where(and(eq(account.providerId, "mock:identity"), eq(account.userId, userId)));
  if (!fixture) return null;
  // 합성 회원의 시나리오만 사용한다. 프로필의 생년월일은 읽지 않는다.
  return {
    di: fixture.subject,
    birthDate: fixture.subject.startsWith("minor-")
      ? String(Number(kstDay().slice(0, 4)) - 14) + "-01-01"
      : "1995-03-24",
  };
}

export async function completeIdentity(
  db: Database,
  p: Principal,
  flow: string,
  input: z.infer<typeof identityComplete>,
) {
  const userId = p.userId;
  const live = p.realm === "prod";
  if (
    (!live && !localOnly(p)) ||
    !userId ||
    p.channel !== "native" ||
    p.scope !== "member" ||
    !proof.safeParse(flow).success
  )
    return null;
  let remote: { id: string; ticketId: string; target: string; verified: ProviderResult | null } | undefined;
  if (live) {
    if (!input.code || !input.state) return null;
    const taken = await takeRemote(
      db,
      p,
      { flow, verifier: input.verifier, code: input.code, state: input.state },
      "identity",
    );
    if (!taken || !("purpose" in taken.sent)) {
      const [previous] = await db
        .select()
        .from(tickets)
        .where(
          and(
            eq(tickets.family, p.familyId),
            eq(tickets.purpose, "identity"),
            eq(tickets.userId, userId),
            eq(tickets.challenge, digest(input.verifier)),
            eq(tickets.digest, digest(input.code)),
            gt(tickets.expiresAt, new Date()),
          ),
        );
      return previous?.consumedAt &&
        previous.payload.flowHash === digest(flow) &&
        previous.payload.state === input.state
        ? { result: previous.payload.result }
        : null;
    }
    const nice = activeIdentityProvider();
    const id = z.string().parse(taken.data.requestId);
    if (nice?.id !== "nice") return null;
    const verified =
      input.decision === "cancel" || !taken.data.reference
        ? null
        : await nice.complete({
            requestId: id,
            params: new URLSearchParams({ web_transaction_id: z.string().parse(taken.data.reference) }),
            secret: z.string().parse(taken.data.secret),
          });
    remote = { id, ticketId: taken.row.id, target: taken.sent.purpose, verified };
  }
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({
        identityHash: user.identityHash,
        identityProvider: user.identityProvider,
        pending: user.deletionRequestedAt,
        suspended: user.suspendedUntil,
      })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!owner || owner.pending || (owner.suspended && owner.suspended > new Date()) || !(await lockFamily(tx, p)))
      return null;
    const [ticket] = await tx
      .select()
      .from(tickets)
      .where(
        and(
          remote ? eq(tickets.id, remote.ticketId) : eq(tickets.digest, digest(flow)),
          eq(tickets.family, p.familyId),
          eq(tickets.userId, userId),
          eq(tickets.purpose, "identity"),
          gt(tickets.expiresAt, new Date()),
          eq(tickets.challenge, digest(input.verifier)),
        ),
      )
      .for("update");
    if (!ticket) return null;
    if (ticket.consumedAt && !remote) return { result: ticket.payload.result };
    const finish = async (result: string) => {
      if (remote) {
        const [closed] = await tx
          .update(checks)
          .set({ status: result, completedAt: new Date(), secret: null })
          .where(and(eq(checks.id, remote.id), eq(checks.userId, userId), eq(checks.status, "processing")))
          .returning({ id: checks.id });
        if (!closed) throw Error("identity");
      }
      await tx
        .update(tickets)
        .set({
          consumedAt: new Date(),
          payload: { result, flowHash: digest(flow), state: input.state },
        })
        .where(eq(tickets.id, ticket.id));
      return { result };
    };
    const target = identityPurpose.safeParse(remote?.target ?? ticket.payload.purpose);
    if (!target.success) return null;
    if (input.decision === "cancel" || (remote && !remote.verified)) return finish("cancelled");
    const verified = remote ? remote.verified : await localIdentity(tx, userId);
    if (!verified) return finish("unavailable");
    const issuer = remote ? "nice" : "mock";
    const identityHash = identityHashOf(issuer, verified.di);
    const [other] = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.identityHash, identityHash), ne(user.id, userId)));
    const today = kstDay();
    const outcome = decideVerificationOutcome({
      purpose: "creator",
      birthDate: verified.birthDate,
      today,
      identityHash,
      provider: issuer,
      account: owner,
      takenByOther: Boolean(other),
    });
    if (outcome === "minor") {
      await saveVerifiedAge(tx, userId, 0);
      return finish(outcome);
    }
    if (outcome !== "verified") return finish(outcome);
    const age = fullAge(verified.birthDate, today);
    await saveVerifiedAge(tx, userId, age);
    await tx
      .update(user)
      .set({
        identityHash,
        identityProvider: issuer,
        ...(target.data === "creator" && age >= minimumAge() ? { creatorVerifiedAt: new Date() } : {}),
      })
      .where(eq(user.id, userId));
    return finish(age >= minimumAge() ? "verified" : "minor");
  });
}
