import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characterDrafts, characters, notifications, payoutRequests, starTransactions, user } from "@/db/schema";
import { creatorAccess, PAYOUT_IDENTITY_REQUIRED } from "@/lib/identity/policy";
import { createPayoutRequest, recordPayoutDecision } from "./payout-requests";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function account(id: string, extras: Partial<typeof user.$inferInsert> = {}) {
  await db.insert(user).values({ id, name: id, email: id + "@test.local", stars: 30_000, creatorGrade: "sprout", ...extras });
}

async function member(id: string) {
  return (await db.select().from(user).where(eq(user.id, id)))[0];
}

test("전환 때 저장 이력으로 제작 예외를 확정하고 미인증자에게만 한 번 알린다", async () => {
  await account("no-work", { foundingCohort: 1 });
  await account("draft");
  await account("private", { adultVerified: true });
  await account("snapshot");
  await account("phone", { adultVerifiedAt: new Date() });
  await account("leaving", { deletionRequestedAt: new Date() });
  await account("system", { role: "system" });
  await db.insert(characters).values([
    { creatorId: "draft", status: "draft" },
    { creatorId: "draft", status: "published" },
    { creatorId: "private", status: "published", visibility: "private" },
    { creatorId: "phone" }, { creatorId: "leaving" }, { creatorId: "system", status: "deleted" },
  ]);
  await db.insert(characterDrafts).values({ userId: "snapshot", data: {} });
  const backfill = readFileSync("./drizzle/0040_creator_identity.sql", "utf8").split("--> statement-breakpoint").at(-1);
  assert.ok(backfill);
  await db.execute(sql.raw(backfill));
  await db.execute(sql.raw(backfill));
  const sent = await db.select().from(notifications).orderBy(notifications.userId);
  assert.deepEqual(sent.map((n) => n.userId), ["draft", "private", "snapshot"]);
  assert.ok(sent.every((n) => n.type === "system" && n.href === "/me/earnings#payout"));
  for (const id of ["draft", "private", "snapshot"]) {
    assert.deepEqual(creatorAccess(await member(id)), { canCreateCharacter: true, identityVerified: false });
  }
  await db.delete(characters).where(eq(characters.creatorId, "draft"));
  assert.equal(creatorAccess(await member("draft")).canCreateCharacter, true);
  assert.equal(creatorAccess(await member("phone")).identityVerified, true);
  assert.equal(creatorAccess(await member("system")).canCreateCharacter, false);
  assert.equal(creatorAccess(await member("no-work")).canCreateCharacter, false);
  await account("after");
  assert.equal(creatorAccess(await member("after")).canCreateCharacter, false);
});

test("미인증 제작자는 플로린 차감·신청이 없고, 인증 후 신청·지급은 각각 한 번만 된다", async () => {
  const id = "payout";
  await account(id, { creatorVerificationDeferred: true, identityHash: "revoked", adultVerified: true });
  assert.deepEqual(await createPayoutRequest(id, 10_000, ""), { ok: false, error: PAYOUT_IDENTITY_REQUIRED });
  assert.equal((await member(id)).stars, 30_000);
  assert.equal((await db.select().from(starTransactions).where(eq(starTransactions.userId, id))).length, 0);
  assert.equal((await db.select().from(payoutRequests).where(eq(payoutRequests.userId, id))).length, 0);

  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, id));
  assert.deepEqual(await createPayoutRequest(id, 10_000, ""), { ok: true, data: { stars: 20_000 } });
  assert.equal((await createPayoutRequest(id, 10_000, "")).ok, false);
  const [request] = await db.select().from(payoutRequests).where(eq(payoutRequests.userId, id));
  const paid = { id: request.id, decision: "paid" as const, adminNote: "" };
  assert.equal((await recordPayoutDecision(paid))?.userId, id);
  assert.equal(await recordPayoutDecision(paid), undefined);
  assert.equal((await member(id)).stars, 20_000);
});

test("도입 전 신청도 미인증·탈퇴 계정은 송금 보류, 반려 환급이나 인증 후 지급은 가능하다", async () => {
  const id = "legacy";
  await account(id, { creatorVerificationDeferred: true });
  const [pending, deleted] = await db.insert(payoutRequests).values([{ userId: id, stars: 10_000 }, { userId: null, stars: 10_000 }]).returning();
  const paid = { id: pending.id, decision: "paid" as const, adminNote: "" };
  assert.equal(await recordPayoutDecision(paid), undefined);
  assert.equal(await recordPayoutDecision({ ...paid, id: deleted.id }), undefined);
  const rejected = { id: pending.id, decision: "rejected" as const, adminNote: "미인증" };
  assert.equal((await recordPayoutDecision(rejected))?.userId, id);
  assert.equal(await recordPayoutDecision(rejected), undefined);
  assert.equal((await member(id)).stars, 40_000);
  const [next] = await db.insert(payoutRequests).values({ userId: id, stars: 10_000 }).returning();
  await db.update(user).set({ adultVerifiedAt: new Date() }).where(eq(user.id, id));
  assert.equal((await recordPayoutDecision({ ...paid, id: next.id }))?.userId, id);
});
