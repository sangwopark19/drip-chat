import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { identityVerifications, notifications, user } from "@/db/schema";
import { creatorAccess } from "./policy";
import { completeIdentityVerification, remindAdultVerificationExpiry, startIdentityVerification } from "./verify";

/*
 * 성인 인증 결과 반영과 만료 알림 테스트. 결과 반영은 모의 업체(IDENTITY_PROVIDER=mock)로
 * 콜백 처리(성인 판정·만 19세 미만·같은 명의 다른 계정·취소·다른 계정 로그인·시간 초과·한 번만)를 확인한다.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
process.env.IDENTITY_PROVIDER = "mock";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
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

async function makeUser() {
  const id = nanoid();
  await db.insert(user).values({ id, name: "테스터", email: `${id}@test.local` });
  return id;
}

/** 시작 화면이 만드는 것과 같은 요청 행 */
async function makeRequest(userId: string, createdAt = new Date()) {
  const id = randomBytes(15).toString("hex");
  await db.insert(identityVerifications).values({ id, userId, provider: "mock", purpose: "adult", providerTxId: id, returnTo: "/settings/safety", createdAt });
  return id;
}

const mockResult = (birthdate: string, di: string) => new URLSearchParams({ result: "ok", birthdate, di });
const statusOf = async (requestId: string) =>
  (await db.select({ status: identityVerifications.status }).from(identityVerifications).where(eq(identityVerifications.id, requestId)))[0]?.status;
const accountOf = async (userId: string) =>
  (await db.select({ at: user.adultVerifiedAt, hash: user.identityHash, provider: user.identityProvider }).from(user).where(eq(user.id, userId)))[0];

async function startCreatorRequest(id: string, returnTo = "/character/new?tab=profile") {
  const started = await startIdentityVerification({ id, adultVerifiedAt: null, identityVerified: false }, "creator", returnTo);
  assert.ok(started.ok);
  return started.form.fields.request;
}

describe("제작자 본인인증", () => {
  test("인증 뒤 제작 화면으로 돌아온다. 콜백 쿼리로 목적을 바꿀 수 없고 성인 권한·설정에는 영향이 없다", async () => {
    const id = await makeUser();
    const request = await startCreatorRequest(id);
    const params = mockResult("1990-01-01", "di-creator");
    params.set("purpose", "adult");
    const done = await completeIdentityVerification("mock", request, params, id);
    assert.deepEqual(done, { result: "verified", returnTo: "/character/new?tab=profile" });
    const [row] = await db.select().from(user).where(eq(user.id, id));
    assert.ok(row.creatorVerifiedAt);
    assert.ok(row.identityHash);
    assert.equal(row.adultVerifiedAt, null);
    assert.equal(row.showAdult, false);
    assert.deepEqual(creatorAccess(row), { canCreateCharacter: true, identityVerified: true });
    assert.deepEqual(await titlesOf(id), []);
    assert.equal((await startIdentityVerification({ ...row, ...creatorAccess(row) }, "creator", "/character/new")).ok, false);
    assert.equal((await completeIdentityVerification("mock", request, params, id)).result, "failed");
    const other = await makeUser();
    assert.equal((await completeIdentityVerification("mock", await makeRequest(other), params, other)).result, "duplicate");
    assert.equal((await completeIdentityVerification("mock", await makeRequest(id), mockResult("1990-01-01", "di-change"), id)).result, "mismatch");
    assert.equal((await completeIdentityVerification("mock", await makeRequest(id), params, id)).result, "verified");
    assert.ok((await accountOf(id)).at);
  });

  test("정산 화면에서 취소하거나 다른 계정과 명의가 겹치면 인증하지 않는다", async () => {
    const id = await makeUser();
    const returnTo = "/me/earnings#payout";
    const cancelled = await completeIdentityVerification("mock", await startCreatorRequest(id, returnTo), new URLSearchParams(), id);
    assert.deepEqual(cancelled, { result: "cancelled", returnTo });
    const other = await makeUser();
    const params = mockResult("1991-04-23", "di-used");
    await completeIdentityVerification("mock", await makeRequest(other), params, other);
    const duplicate = await completeIdentityVerification("mock", await startCreatorRequest(id, returnTo), params, id);
    assert.deepEqual(duplicate, { result: "duplicate", returnTo });
    const [row] = await db.select().from(user).where(eq(user.id, id));
    assert.equal(row.identityHash, null);
    assert.equal(creatorAccess(row).identityVerified, false);
  });
});

describe("본인확인 결과 반영", () => {
  test("만 19세 이상이면 인증 시각·명의 해시를 저장하고, 같은 요청은 다시 반영하지 않는다", async () => {
    const userId = await makeUser();
    const requestId = await makeRequest(userId);
    const done = await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-adult"), userId);
    assert.deepEqual(done, { result: "verified", returnTo: "/settings/safety" });
    const account = await accountOf(userId);
    assert.ok(account.at);
    assert.match(account.hash ?? "", /^[0-9a-f]{64}$/);
    assert.equal(account.provider, "mock");
    assert.equal(await statusOf(requestId), "verified");
    assert.deepEqual(await titlesOf(userId), ["성인 인증을 마쳤어요"]);

    const again = await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-adult"), userId);
    assert.equal(again.result, "failed");
  });

  test("성인 작품을 보려고 인증하면 성인작 보기도 켜고, 결제용 인증과 기간만 늘리는 재인증은 설정을 그대로 둔다", async () => {
    const work = "/settings/safety?next=" + encodeURIComponent("/character/00000000-0000-4000-8000-000000000001");
    const room = "/settings/safety?next=" + encodeURIComponent("/chat/00000000-0000-4000-8000-000000000001");
    const cases: [returnTo: string, again: boolean, on: boolean][] = [
      ["/settings/safety", false, true], [work, false, true], [room, false, true], ["/store", false, false], ["/store?tab=pass", false, false],
      ["/settings/safety", true, false], [room, true, false], ["/store", true, false],
      [work, true, true], ["/settings/safety?next=%2Fadult", true, true],
    ];
    for (const [i, [returnTo, again, on]] of cases.entries()) {
      const id = await makeUser();
      const started = await startIdentityVerification(
        { id, adultVerifiedAt: again ? new Date("2024-01-01T00:00:00Z") : null, identityVerified: again }, "adult", returnTo);
      assert.ok(started.ok);
      const done = await completeIdentityVerification("mock", started.form.fields.request, mockResult("1990-01-01", `di-open-${i}`), id);
      assert.deepEqual(done, { result: "verified", returnTo }, returnTo);
      const [row] = await db.select().from(user).where(eq(user.id, id));
      assert.equal(row.showAdult, on, `${returnTo} ${again}`);
      const [note] = await db.select({ body: notifications.body }).from(notifications).where(eq(notifications.userId, id));
      assert.equal(note.body?.includes("성인작 보기도 켰어요"), on, returnTo);
    }
  });

  test("만 19세 미만이거나 취소하면 성인작 보기를 켜지 않는다", async () => {
    for (const params of [mockResult("2015-01-01", "di-closed"), new URLSearchParams({ result: "cancel" })]) {
      const id = await makeUser();
      await completeIdentityVerification("mock", await makeRequest(id), params, id);
      const [row] = await db.select().from(user).where(eq(user.id, id));
      assert.equal(row.showAdult, false);
    }
  });

  test("만 19세 미만이면 저장하지 않는다", async () => {
    const userId = await makeUser();
    const requestId = await makeRequest(userId);
    assert.equal((await completeIdentityVerification("mock", requestId, mockResult("2015-01-01", "di-minor"), userId)).result, "minor");
    assert.equal((await accountOf(userId)).at, null);
    assert.equal(await statusOf(requestId), "minor");
  });

  test("같은 명의로 성인 인증한 다른 계정이 있으면 막는다", async () => {
    const first = await makeUser();
    const second = await makeUser();
    await completeIdentityVerification("mock", await makeRequest(first), mockResult("1990-01-01", "di-shared"), first);
    const requestId = await makeRequest(second);
    assert.equal((await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-shared"), second)).result, "duplicate");
    assert.equal((await accountOf(second)).hash, null);
  });

  test("본인확인 창을 닫고 돌아오면 취소로 남긴다", async () => {
    const userId = await makeUser();
    const requestId = await makeRequest(userId);
    const cancelled = await completeIdentityVerification("mock", requestId, new URLSearchParams({ result: "cancel" }), userId);
    assert.equal(cancelled.result, "cancelled");
    assert.equal(await statusOf(requestId), "cancelled");
  });

  test("로그인이 풀렸으면 반영을 미루고, 다른 계정이면 반영하지 않는다", async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const requestId = await makeRequest(owner);
    assert.equal((await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-login"), null)).result, "login");
    assert.equal((await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-login"), other)).result, "failed");
    assert.equal(await statusOf(requestId), "requested");
    // 원래 계정으로 로그인해 같은 주소로 돌아오면 반영된다.
    assert.equal((await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-login"), owner)).result, "verified");
  });

  test("10분이 지난 요청은 시간 초과로 끝낸다", async () => {
    const userId = await makeUser();
    const requestId = await makeRequest(userId, new Date(Date.now() - 11 * 60_000));
    assert.equal((await completeIdentityVerification("mock", requestId, mockResult("1990-01-01", "di-late"), userId)).result, "expired");
    assert.equal(await statusOf(requestId), "expired");
  });

  test("요청 번호 형식이 틀리거나 업체가 다르면 찾지 않는다", async () => {
    const userId = await makeUser();
    const requestId = await makeRequest(userId);
    assert.equal((await completeIdentityVerification("nice", requestId, mockResult("1990-01-01", "di-x"), userId)).result, "failed");
    assert.equal((await completeIdentityVerification("mock", "not-a-request", mockResult("1990-01-01", "di-x"), userId)).result, "failed");
    assert.equal(await statusOf(requestId), "requested");
  });
});
