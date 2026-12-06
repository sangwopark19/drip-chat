import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, like, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { betaCreatorEmailCorrections as corrections, betaCreatorRecipients as recipients, pointTransactions, user, verification } from "@/db/schema";
import { CLOSED_BETA_COHORT, FOUNDING_BONUS_RATE } from "@/lib/creator-rates";
import { emailHash } from "@/lib/email-hash";
import { sendMail } from "@/lib/mail";
import { notify } from "@/lib/notifications";
import { grantPoints, type Executor } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";

const CROWNS = 30_000;
const MANUAL_GRANT = "운영자 지급(개발용): 제작자 크라운";
const LINK_PREFIX = "beta-creator-link:";
const LINK_MINUTES = 30;
const pending = (hash: string) => and(eq(recipients.emailHash, hash), isNull(recipients.grantedAt));
const linkId = (token: string) => LINK_PREFIX + createHash("sha256").update(token).digest("hex");

export async function hasBetaCreatorGrant(userId: string) {
  const [claimed] = await db.select({ at: recipients.grantedAt }).from(recipients).where(eq(recipients.grantedUserId, userId));
  return !!claimed?.at;
}

async function award(tx: Executor, userId: string, hash: string, proof: { linkId: string } | "account") {
  const [owner] = await tx.select({ email: user.email, verified: user.emailVerified, suspended: user.suspendedUntil }).from(user)
    .where(and(eq(user.id, userId), isNull(user.deletionRequestedAt))).for("update");
  if (!owner || (owner.suspended && owner.suspended > new Date())) return "unavailable";
  if (proof === "account" && emailHash(owner.email) !== hash) return "unavailable";
  const [reservation] = await tx.select({ hash: recipients.emailHash }).from(recipients).where(pending(hash)).for("update");
  if (!reservation) return "unavailable";
  const [previous] = await tx.select({ at: recipients.grantedAt }).from(recipients).where(eq(recipients.grantedUserId, userId));
  if (previous) return "unavailable";
  if (proof !== "account") {
    const consumed = await tx.delete(verification).where(and(eq(verification.id, proof.linkId),
      eq(verification.identifier, LINK_PREFIX + userId), eq(verification.value, hash),
      gt(verification.expiresAt, sql`now()`))).returning({ id: verification.id });
    if (!consumed.length) return "unavailable";
  }
  const [manual] = await tx.select({ at: pointTransactions.createdAt }).from(pointTransactions).where(and(
    eq(pointTransactions.userId, userId), eq(pointTransactions.type, "admin"), eq(pointTransactions.amount, CROWNS),
    eq(pointTransactions.description, MANUAL_GRANT),
  )).limit(1);
  if (!manual && proof === "account" && !owner.verified) return "unavailable";
  if (!manual) {
    await grantPoints(userId, CROWNS, "beta_creator", "클로즈베타 제작자 개발용 크라운", { kind: "dev", expiresInDays: null }, tx);
  }
  await tx.update(recipients).set({ grantedUserId: userId, grantedAt: manual?.at ?? new Date() }).where(pending(hash));
  // 클로즈베타 제작자로 지정한다. 모집 때 약속대로 활동 조건 없이 모든 작품에 배분율 가산을 받는다(lib/founding.ts).
  // 중대 위반으로 박탈된 계정은 되살리지 않는다.
  await tx
    .update(user)
    .set({
      foundingStatus: "active",
      foundingCohort: CLOSED_BETA_COHORT,
      foundingMissMonths: 0,
      foundingSince: sql`coalesce(${user.foundingSince}, now())`,
    })
    .where(and(eq(user.id, userId), ne(user.foundingStatus, "revoked")));
  return manual ? "recorded" : "granted";
}

function notifyGrant(userId: string) {
  return notify(userId, {
    type: "reward",
    title: "개발용 크라운 30,000개가 지급되었어요",
    body: `클로즈베타 제작자로 등록돼 모든 작품의 대화 수익 배분율에 ${Math.round(FOUNDING_BONUS_RATE * 100)}%p를 계속 더해 드려요. 첫 작품을 만들어 보세요.`,
    href: "/beta/creator",
  });
}

/** 소셜 가입·이메일 인증·재로그인에서 같은 선정 주소를 자동 대조한다. */
export async function claimBetaCreatorCrowns(userId: string, email: string) {
  const hash = emailHash(email);
  const [listed] = await db.select({ hash: recipients.emailHash }).from(recipients).where(pending(hash));
  if (!listed) return false;
  const result = await db.transaction((tx) => award(tx, userId, hash, "account"));
  if (result === "granted") await notifyGrant(userId);
  return result === "granted";
}

/** 회원 계정과 신청 주소 모두에 묶인 링크를 보낸다. 회원 화면에는 선정 여부를 노출하지 않는다. */
export async function sendBetaCreatorLink(userId: string, address: string) {
  if (!(await rateLimit(`beta-creator-request:${userId}`, 5, 3600))) return "limited";
  const hash = emailHash(address);
  if (await hasBetaCreatorGrant(userId)) return "requested";
  const token = randomBytes(32).toString("base64url");
  const id = linkId(token);
  const issued = await db.transaction(async (tx) => {
    const [listed] = await tx.select({ hash: recipients.emailHash }).from(recipients).where(pending(hash)).for("share");
    if (!listed || !await rateLimit(`beta-creator-mail:${hash}`, 5, 3600, 1, tx)) return false;
    await tx.insert(verification).values({
      id, identifier: LINK_PREFIX + userId, value: hash, expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
    });
    return true;
  });
  if (!issued) return "requested";
  const link = new URL("/beta/creator", process.env.BETTER_AUTH_URL || "https://areun.ai");
  link.hash = `claim=${token}`;
  try {
    await sendMail({
      to: address, subject: "[아른] 클로즈베타 제작자 30,000크라운 받기", heading: "제작자 지원금을 받을 계정을 확인해 주세요",
      body: `링크를 요청한 아른 계정으로 로그인한 뒤 지원금을 받으세요. 링크는 ${LINK_MINUTES}분 동안 유효해요. 직접 요청한 경우에만 진행해 주세요.`,
      actionLabel: "신청 이메일 확인하고 크라운 받기", actionUrl: link.href,
    });
  } catch {
    await db.delete(verification).where(eq(verification.id, id));
    return "delivery-failed";
  }
  return "requested";
}

/** 메일을 여는 GET은 지급하지 않는다. 요청자 세션에서 확인할 때 링크 소비와 원장을 함께 커밋한다. */
export async function redeemBetaCreatorLink(userId: string, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const id = linkId(token);
  const result = await db.transaction(async (tx) => {
    const [proof] = await tx.select({ hash: verification.value }).from(verification).where(and(eq(verification.id, id),
      eq(verification.identifier, LINK_PREFIX + userId), gt(verification.expiresAt, sql`now()`)));
    return proof ? award(tx, userId, proof.hash, { linkId: id }) : "unavailable";
  });
  if (result === "granted") await notifyGrant(userId);
  return result === "granted" || result === "recorded";
}

// 명단 등록과 정정은 운영자 작업이다. 같은 원본 파일의 재등록과 정정이 겹치는 경우도 순서대로 처리한다.
function lockEnrollment(tx: Executor) {
  return tx.execute(sql`select pg_advisory_xact_lock(hashtext('areun.beta-creator.enrollment'))`);
}

/** 명단을 먼저 커밋한 다음 기존 계정을 확인한다. 동시 가입과 등록이 서로를 놓치지 않는다. */
export async function registerBetaCreatorEmails(addresses: string[]) {
  const emails = [...new Set(addresses.map((s) => s.trim().toLowerCase()))];
  const hashes = emails.map(emailHash);
  await db.transaction(async (tx) => {
    await lockEnrollment(tx);
    const retired = await tx.select({ hash: corrections.previousHash }).from(corrections).where(inArray(corrections.previousHash, hashes));
    const excluded = new Set(retired.map((row) => row.hash));
    const rows = hashes.filter((hash) => !excluded.has(hash)).map((hash) => ({ emailHash: hash }));
    if (rows.length) await tx.insert(recipients).values(rows).onConflictDoNothing();
  });
  const accounts = await db.select({ id: user.id, email: user.email }).from(user).where(inArray(sql`lower(${user.email})`, emails));
  let granted = 0;
  for (const account of accounts) {
    if (await claimBetaCreatorCrowns(account.id, account.email)) granted++;
  }
  const [counts] = await db.select({
    total: sql<number>`count(*)::int`,
    complete: sql<number>`count(${recipients.grantedAt})::int`,
  }).from(recipients).where(inArray(recipients.emailHash, hashes));
  return { ...counts, granted };
}

/** 운영자가 신청자에게 정정 주소를 확인한 뒤, 미지급 선정 건만 옮긴다. */
export async function correctBetaCreatorEmail(from: string, to: string) {
  const oldHash = emailHash(from);
  const newHash = emailHash(to);
  if (oldHash === newHash) return false;
  const changed = await db.transaction(async (tx) => {
    await lockEnrollment(tx);
    const retired = await tx.select().from(corrections).where(inArray(corrections.previousHash, [oldHash, newHash]));
    if (retired.some((row) => row.previousHash === newHash)) return false;
    if (retired.some((row) => row.previousHash === oldHash)) return retired.some((row) => row.previousHash === oldHash && row.correctedHash === newHash);
    const [old] = await tx.select({ at: recipients.createdAt }).from(recipients).where(pending(oldHash)).for("update");
    if (!old) return false;
    const inserted = await tx.insert(recipients).values({ emailHash: newHash, createdAt: old.at }).onConflictDoNothing().returning();
    if (!inserted.length) return false;
    await tx.insert(corrections).values({ previousHash: oldHash, correctedHash: newHash });
    await tx.delete(recipients).where(pending(oldHash));
    await tx.delete(verification).where(and(like(verification.identifier, LINK_PREFIX + "%"), eq(verification.value, oldHash)));
    return true;
  });
  if (changed) {
    const [account] = await db.select({ id: user.id, email: user.email }).from(user).where(eq(sql`lower(${user.email})`, to.trim().toLowerCase()));
    if (account) await claimBetaCreatorCrowns(account.id, account.email);
  }
  return changed;
}
