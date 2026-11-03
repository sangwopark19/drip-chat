import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { notifications, user } from "@/db/schema";
import { remindAdultVerificationExpiry } from "./verify";

/*
 * 성인 인증 만료 알림 테스트: 만료 30일·7일 전 계정에 알리고, 탈퇴 대기 중인 계정은 건너뛴다.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function makeVerifiedUser(adultVerifiedAt: Date, deletionRequestedAt: Date | null = null) {
  const id = nanoid();
  await db.insert(user).values({ id, name: "테스터", email: `${id}@test.local`, adultVerifiedAt, deletionRequestedAt });
  return id;
}

const titlesOf = async (userId: string) =>
  (await db.select({ title: notifications.title }).from(notifications).where(eq(notifications.userId, userId))).map((n) => n.title);

describe("성인 인증 만료 알림", () => {
  test("만료 30일 전 계정에 알리고, 탈퇴 대기 중인 계정은 건너뛴다", async () => {
    // 2025-12-03 12:00(KST)에 인증하면 2026-12-03에 끝나므로 2026-11-03이 30일 전이다.
    const verifiedAt = new Date("2025-12-03T03:00:00Z");
    const active = await makeVerifiedUser(verifiedAt);
    const leaving = await makeVerifiedUser(verifiedAt, new Date("2026-11-01T00:00:00Z"));

    assert.equal(await remindAdultVerificationExpiry("2026-11-03"), 1);
    assert.deepEqual(await titlesOf(active), ["성인 인증이 30일 뒤에 끝나요"]);
    assert.deepEqual(await titlesOf(leaving), []);
  });
});
