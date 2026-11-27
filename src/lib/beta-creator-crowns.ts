import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { betaCreatorRecipients, pointTransactions, user } from "@/db/schema";
import { emailHash } from "@/lib/email-hash";
import { notify } from "@/lib/notifications";
import { grantPoints } from "@/lib/points";

const CROWNS = 30_000;
const MANUAL_GRANT = "운영자 지급(개발용): 제작자 크라운";

/** 기존 수동 지급도 같은 지원금으로 인정한다. 확인된 주소에만 새 크라운을 지급한다. */
export async function claimBetaCreatorCrowns(userId: string, email: string) {
  const hash = emailHash(email);
  const pending = and(eq(betaCreatorRecipients.emailHash, hash), isNull(betaCreatorRecipients.grantedAt));
  const [listed] = await db.select({ hash: betaCreatorRecipients.emailHash }).from(betaCreatorRecipients).where(pending);
  if (!listed) return false;

  const granted = await db.transaction(async (tx) => {
    const [owner] = await tx.select({ email: user.email, verified: user.emailVerified }).from(user)
      .where(and(eq(user.id, userId), isNull(user.deletionRequestedAt))).for("update");
    if (!owner || emailHash(owner.email) !== hash) return false;
    const [reservation] = await tx.select({ hash: betaCreatorRecipients.emailHash }).from(betaCreatorRecipients).where(pending).for("update");
    if (!reservation) return false;
    const [previous] = await tx.select({ at: betaCreatorRecipients.grantedAt }).from(betaCreatorRecipients)
      .where(eq(betaCreatorRecipients.grantedUserId, userId));
    if (previous) return false;
    const [manual] = await tx.select({ at: pointTransactions.createdAt }).from(pointTransactions).where(and(
      eq(pointTransactions.userId, userId), eq(pointTransactions.type, "admin"), eq(pointTransactions.amount, CROWNS),
      eq(pointTransactions.description, MANUAL_GRANT),
    )).limit(1);
    if (!manual && !owner.verified) return false;
    if (!manual) {
      await grantPoints(userId, CROWNS, "beta_creator", "클로즈베타 제작자 개발용 크라운", { kind: "dev", expiresInDays: null }, tx);
    }
    await tx.update(betaCreatorRecipients).set({ grantedUserId: userId, grantedAt: manual?.at ?? new Date() }).where(pending);
    return !manual;
  });
  if (granted) {
    await notify(userId, { type: "reward", title: "개발용 크라운 30,000개가 지급되었어요", body: "클로즈베타 작품 제작에 사용할 수 있어요.", href: "/points" });
  }
  return granted;
}

/** 명단을 먼저 커밋한 다음 기존 계정을 확인한다. 동시 가입과 등록이 서로를 놓치지 않는다. */
export async function registerBetaCreatorEmails(addresses: string[]) {
  const emails = [...new Set(addresses.map((s) => s.trim().toLowerCase()))];
  const hashes = emails.map(emailHash);
  await db.insert(betaCreatorRecipients).values(hashes.map((hash) => ({ emailHash: hash }))).onConflictDoNothing();
  const accounts = await db.select({ id: user.id, email: user.email }).from(user).where(inArray(sql`lower(${user.email})`, emails));
  let granted = 0;
  for (const account of accounts) {
    if (await claimBetaCreatorCrowns(account.id, account.email)) granted++;
  }
  const [counts] = await db.select({
    total: sql<number>`count(*)::int`,
    complete: sql<number>`count(${betaCreatorRecipients.grantedAt})::int`,
  }).from(betaCreatorRecipients).where(inArray(betaCreatorRecipients.emailHash, hashes));
  return { ...counts, granted };
}
