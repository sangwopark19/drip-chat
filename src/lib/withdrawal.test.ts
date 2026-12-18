import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, chatRooms, creatorEarnings, deletedAccounts, payoutRequests, session, user } from "@/db/schema";
import { WITHDRAWAL_GRACE_DAYS, WITHDRAWN_CREATOR_ID } from "@/lib/config";
import { emailHash } from "@/lib/email-hash";
import { purgeWithdrawnAccounts, requestWithdrawal, restoreWithdrawal, withdrawalDeadline } from "./withdrawal";

/*
 * 30일 탈퇴 대기 테스트: 신청·철회, 대기 중 보존, 기간 뒤 삭제(다른 이용자의 대화방·정산 기록이 걸린 캐릭터는 비워서 남김).
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const DAY_MS = 86_400_000;

async function makeUser(name = "테스터") {
  const id = nanoid();
  const email = `${id}@test.local`;
  await db.insert(user).values({ id, name, email });
  return { id, email };
}

async function makeCharacter(creatorId: string, status = "published") {
  const [c] = await db
    .insert(characters)
    .values({
      creatorId,
      name: "윤서진",
      description: "소개",
      tagline: "한 줄 소개",
      coverImage: "/files/u/cover.webp",
      systemPrompt: "비밀 프롬프트",
      status,
      images: [{ url: "/seed/a.webp" }] as never,
    })
    .returning({ id: characters.id });
  return c.id;
}

async function makeRoom(userId: string, characterId: string) {
  const [r] = await db.insert(chatRooms).values({ userId, characterId }).returning({ id: chatRooms.id });
  return r.id;
}

const characterOf = async (id: string) => (await db.select().from(characters).where(eq(characters.id, id)))[0];
const userOf = async (id: string) => (await db.select().from(user).where(eq(user.id, id)))[0];

describe("탈퇴 신청·철회", () => {
  test("신청하면 대기가 시작되고 공개 캐릭터를 숨기며 모든 세션을 지운다. 철회하면 되돌린다", async () => {
    const me = await makeUser();
    const published = await makeCharacter(me.id);
    const draft = await makeCharacter(me.id, "draft");
    await db.insert(session).values({ id: nanoid(), token: nanoid(), userId: me.id, expiresAt: new Date(Date.now() + DAY_MS) });

    assert.equal(await requestWithdrawal(me.id, "이용 빈도 낮음"), true);
    assert.equal(await requestWithdrawal(me.id, "다시"), false, "이미 대기 중이면 바꾸지 않는다");
    const pending = await userOf(me.id);
    assert.ok(pending.deletionRequestedAt);
    assert.equal(pending.deletionReason, "이용 빈도 낮음");
    assert.equal((await characterOf(published)).status, "withdrawn");
    assert.equal((await characterOf(draft)).status, "draft");
    assert.equal((await db.select().from(session).where(eq(session.userId, me.id))).length, 0);

    assert.equal(await restoreWithdrawal(me.id), true);
    assert.equal(await restoreWithdrawal(me.id), false);
    const restored = await userOf(me.id);
    assert.equal(restored.deletionRequestedAt, null);
    assert.equal(restored.deletionReason, "");
    assert.equal((await characterOf(published)).status, "published");
    assert.equal((await characterOf(draft)).status, "draft");
  });
});

describe("대기 기간 뒤 삭제", () => {
  test(`${WITHDRAWAL_GRACE_DAYS}일이 지나기 전이나 철회한 계정은 지우지 않는다`, async () => {
    const t0 = new Date("2026-11-03T00:00:00Z");
    const waiting = await makeUser();
    const restored = await makeUser();
    await requestWithdrawal(waiting.id, "", t0);
    await requestWithdrawal(restored.id, "", t0);
    assert.equal(await restoreWithdrawal(restored.id, new Date(withdrawalDeadline(t0).getTime() - 1)), true);
    assert.equal(await restoreWithdrawal(waiting.id, withdrawalDeadline(t0)), false);

    const almost = new Date(withdrawalDeadline(t0).getTime() - 1);
    assert.equal(await purgeWithdrawnAccounts(almost), 0);
    assert.ok(await userOf(waiting.id));
    assert.equal(await purgeWithdrawnAccounts(new Date(t0.getTime() + 40 * DAY_MS)), 1, "대기 중인 계정만 지운다");
    assert.equal(await userOf(waiting.id), undefined);
    assert.ok(await userOf(restored.id));
  });

  test("다른 이용자의 대화방·정산 기록이 걸린 캐릭터는 설정을 비워 남기고, 나머지는 함께 지운다", async () => {
    const t0 = new Date("2026-11-04T00:00:00Z");
    const creator = await makeUser("제작자");
    const fan = await makeUser("팬");
    const shared = await makeCharacter(creator.id);
    const alone = await makeCharacter(creator.id);
    const earned = await makeCharacter(creator.id);
    const fanRoom = await makeRoom(fan.id, shared);
    const ownRoom = await makeRoom(creator.id, shared);
    await makeRoom(creator.id, alone);
    await db.insert(creatorEarnings).values({ day: "2026-11-01", characterId: earned, creatorId: creator.id, paidSpent: 100, stars: 15 });
    const [payout] = await db.insert(payoutRequests).values({ userId: creator.id, stars: 10_000, status: "paid" }).returning({ id: payoutRequests.id });

    await requestWithdrawal(creator.id, "기타: 그만 쓸래요", t0);
    assert.equal(await purgeWithdrawnAccounts(new Date(t0.getTime() + (WITHDRAWAL_GRACE_DAYS + 1) * DAY_MS)), 1);

    assert.equal(await userOf(creator.id), undefined);
    assert.equal((await userOf(WITHDRAWN_CREATOR_ID)).role, "system");

    const tomb = await characterOf(shared);
    assert.equal(tomb.creatorId, WITHDRAWN_CREATOR_ID);
    assert.equal(tomb.status, "deleted");
    assert.equal(tomb.systemPrompt, "");
    assert.equal(tomb.description, "");
    assert.equal(tomb.tagline, "");
    assert.equal(tomb.coverImage, "");
    assert.deepEqual(tomb.images, []);
    assert.equal(tomb.name, "윤서진", "다른 이용자의 대화방에 보일 이름은 남긴다");
    assert.equal((await characterOf(earned)).creatorId, WITHDRAWN_CREATOR_ID, "정산 기록이 걸린 캐릭터도 남긴다");
    assert.equal(await characterOf(alone), undefined, "아무도 쓰지 않은 캐릭터는 지운다");

    const rooms = await db.select({ id: chatRooms.id }).from(chatRooms).where(eq(chatRooms.characterId, shared));
    assert.deepEqual(
      rooms.map((r) => r.id),
      [fanRoom],
      "팬의 대화방은 남고 제작자 본인의 대화방은 지워진다",
    );
    assert.ok(!rooms.some((r) => r.id === ownRoom));

    const [earning] = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, earned));
    assert.equal(earning.creatorId, null);
    assert.equal(earning.stars, 15);
    const [kept] = await db.select().from(payoutRequests).where(eq(payoutRequests.id, payout.id));
    assert.equal(kept.userId, null);
    assert.equal(kept.stars, 10_000);

    const [history] = await db.select().from(deletedAccounts).where(eq(deletedAccounts.emailHash, emailHash(creator.email)));
    assert.equal(history.reason, "기타: 그만 쓸래요");

    // 팬이 대화방을 지우면 남겨 둔 캐릭터도 다음 정기 작업에서 지운다(정산 기록이 걸린 것은 남긴다).
    await db.delete(chatRooms).where(eq(chatRooms.id, fanRoom));
    await purgeWithdrawnAccounts(new Date(t0.getTime() + (WITHDRAWAL_GRACE_DAYS + 2) * DAY_MS));
    assert.equal(await characterOf(shared), undefined);
    assert.ok(await characterOf(earned));
  });
});
