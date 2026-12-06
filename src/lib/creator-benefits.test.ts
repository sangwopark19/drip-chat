import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, characterUpdates, creatorEarnings, creatorGrants, notifications, orders, pointTransactions, referrals, starTransactions, user } from "@/db/schema";
import { creatorRate, donationRate, settleCreatorEarnings } from "@/lib/creator";
import { CLOSED_BETA_COHORT, firstPublicAt, hasFoundingRateBonus } from "@/lib/creator-rates";
import { settleCreatorGrants } from "@/lib/creator-grants";
import { checkFoundingMonthly, maybeEnrollFounding } from "@/lib/founding";
import { grantPoints, spendPoints } from "@/lib/points";
import { setSetting } from "@/lib/settings";
import { fulfillOrder } from "./payments";

/*
 * 정책안 v2.8 제작자 혜택 테스트: 배분율(등급·단독 공개·신작·파운딩), 일일 정산 기록, 파운딩 유지 판정·선착순 모집, 팬 유입 보상, 후원 비율.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const DAY = 86_400_000;

async function newUser(patch: Partial<typeof user.$inferInsert> = {}) {
  const id = `u_${nanoid(10)}`;
  await db.insert(user).values({ id, name: `제작자${id.slice(-3)}`, email: `${id}@t.io`, emailVerified: true, ...patch });
  return id;
}

async function newCharacter(creatorId: string, patch: Partial<typeof characters.$inferInsert> = {}) {
  const [row] = await db
    .insert(characters)
    .values({ creatorId, name: "캐릭터", status: "published", visibility: "public", publishedAt: new Date(Date.now() - 60 * DAY), ...patch })
    .returning({ id: characters.id });
  return row.id;
}

describe("공개 시각 (firstPublicAt)", () => {
  const registered = new Date("2026-11-10T10:00:00+09:00");
  const opened = new Date("2026-12-04T10:00:00+09:00");

  test("비공개·링크 공개로 등록해 둔 동안은 비어 있고, 처음 전체 공개할 때 찍힌다", () => {
    assert.equal(firstPublicAt(null, false, registered), null);
    assert.equal(firstPublicAt(null, true, opened), opened);
  });

  test("한번 찍히면 비공개로 돌렸다 다시 열어도 바뀌지 않는다", () => {
    assert.equal(firstPublicAt(registered, false, opened), registered);
    assert.equal(firstPublicAt(registered, true, opened), registered);
  });

  test("링크 공개로 먼저 등록한 온리 작품의 신작 가산은 전체 공개한 날부터 30일이다", () => {
    const rate = (publishedAt: Date | null, day: string) => creatorRate({ grade: "legend", isExclusive: true, publishedAt, founding: false, day });
    assert.equal(rate(firstPublicAt(null, false, registered), "2026-11-20"), 0.24);
    const publishedAt = firstPublicAt(null, true, opened);
    assert.equal(rate(publishedAt, "2026-12-04"), 0.29);
    assert.equal(rate(publishedAt, "2027-01-02"), 0.29);
    assert.equal(rate(publishedAt, "2027-01-03"), 0.24);
  });
});

describe("배분율 (creatorRate)", () => {
  const day = "2026-12-01";
  const old = new Date("2026-10-01T00:00:00+09:00");
  test("등급 배분율에 단독 공개 +6%p, 공개 30일 안 신작 +5%p, 파운딩 +3%p를 더한다", () => {
    assert.equal(creatorRate({ grade: "sprout", isExclusive: false, publishedAt: old, founding: false, day }), 0.1);
    assert.equal(creatorRate({ grade: "legend", isExclusive: true, publishedAt: old, founding: false, day }), 0.24);
    assert.equal(creatorRate({ grade: "legend", isExclusive: true, publishedAt: new Date("2026-11-15T00:00:00+09:00"), founding: true, day }), 0.32);
    assert.equal(creatorRate({ grade: "none", isExclusive: true, publishedAt: old, founding: true, day }), 0);
  });

  test("파운딩 가산은 활동 중이면 붙고, 클로즈베타 기수는 휴식 중이어도 붙는다", () => {
    for (const cohort of [CLOSED_BETA_COHORT, 2, null]) {
      assert.equal(hasFoundingRateBonus("active", cohort), true);
      assert.equal(hasFoundingRateBonus("resting", cohort), cohort === CLOSED_BETA_COHORT);
      assert.equal(hasFoundingRateBonus("revoked", cohort), false);
      assert.equal(hasFoundingRateBonus("", cohort), false);
    }
  });

  test("후원은 베스트(star) 등급 이상 85%, 그 밖 80%", () => {
    assert.deepEqual(["sprout", "rising", "star", "legend", "official"].map(donationRate), [0.8, 0.8, 0.85, 0.85, 0.85]);
  });
});

describe("일일 정산", () => {
  test("유료 몫에 배분율을 곱해 적립하고, 정산 기록에 배분율과 보너스 제외분을 남긴다", async () => {
    const creator = await newUser({ creatorGrade: "rising", foundingStatus: "active" });
    const fan = await newUser();
    const characterId = await newCharacter(creator, { isExclusive: true });
    await grantPoints(fan, 1000, "charge", "충전", { kind: "paid" });
    await grantPoints(fan, 200, "admin", "보너스", { kind: "bonus", expiresInDays: 30 });
    await spendPoints(fan, 1200, "chat", "대화", { characterId });
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    await settleCreatorEarnings(today);
    const [row] = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId));
    // 스타 14% + 단독 6%p + 파운딩 3%p = 23%
    assert.deepEqual([row.paidSpent, row.bonusSpent, row.rateBp, row.stars], [1000, 200, 2300, 230]);
  });

  test("휴식 중인 클로즈베타 제작자도 기존·신규 일반 작품과 아른 온리 작품 모두 가산을 받고, 선착순 제작자는 받지 않는다", async () => {
    const beta = await newUser({ creatorGrade: "sprout", foundingStatus: "resting", foundingCohort: CLOSED_BETA_COHORT, foundingMissMonths: 3 });
    const late = await newUser({ creatorGrade: "sprout", foundingStatus: "resting", foundingCohort: null, foundingMissMonths: 3 });
    const fan = await newUser();
    const day = "2027-04-02";
    const oldRelease = new Date("2026-12-14T12:00:00+09:00");
    const newRelease = new Date("2027-04-01T12:00:00+09:00");
    const works = [
      { id: await newCharacter(beta, { publishedAt: oldRelease }), rateBp: 1300 },
      { id: await newCharacter(beta, { publishedAt: newRelease }), rateBp: 1300 },
      { id: await newCharacter(beta, { publishedAt: oldRelease, isExclusive: true }), rateBp: 1900 },
      { id: await newCharacter(beta, { publishedAt: newRelease, isExclusive: true }), rateBp: 2400 },
      { id: await newCharacter(late, { publishedAt: oldRelease }), rateBp: 1000 },
    ];
    await db.insert(pointTransactions).values(works.map(({ id }) => ({
      userId: fan, characterId: id, type: "chat", amount: -10_000, bonusAmount: 0, balanceAfter: 0,
      createdAt: new Date(`${day}T12:00:00+09:00`),
    })));
    await settleCreatorEarnings(day);
    await settleCreatorEarnings(day);
    const rows = await db.select().from(creatorEarnings).where(eq(creatorEarnings.day, day));
    for (const { id, rateBp } of works) {
      const found = rows.filter((r) => r.characterId === id);
      assert.equal(found.length, 1, "같은 날을 두 번 정산하지 않는다");
      assert.deepEqual([found[0].rateBp, found[0].stars], [rateBp, rateBp]);
    }
  });
});

describe("파운딩 제작자", () => {
  test("매월 1일 최근 90일 활동이 없으면 개월 수를 세고, 3개월째 휴식 중으로, 다시 활동하면 되살린다", async () => {
    await setSetting("foundingCheckedMonth", "");
    const firstDay = new Date(`${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 7)}-01T03:00:00+09:00`);
    const idle = await newUser({ creatorGrade: "sprout", foundingStatus: "active", foundingMissMonths: 2 });
    const busy = await newUser({ creatorGrade: "sprout", foundingStatus: "resting", foundingMissMonths: 3 });
    await newCharacter(idle, { publishedAt: new Date(firstDay.getTime() - 200 * DAY) });
    const busyChar = await newCharacter(busy, { publishedAt: new Date(firstDay.getTime() - 200 * DAY) });
    await db.insert(characterUpdates).values({ characterId: busyChar, fields: ["systemPrompt"], createdAt: new Date(firstDay.getTime() - 10 * DAY) });

    assert.equal(await checkFoundingMonthly(new Date(firstDay.getTime() + 4 * DAY)), null, "1~3일이 아니면 판정하지 않는다");
    assert.ok(await checkFoundingMonthly(firstDay));
    assert.equal(await checkFoundingMonthly(firstDay), null, "같은 달은 한 번만 판정한다");
    const rows = await db.select({ id: user.id, status: user.foundingStatus, miss: user.foundingMissMonths }).from(user);
    const by = new Map(rows.map((r) => [r.id, r]));
    assert.deepEqual([by.get(idle)?.status, by.get(idle)?.miss], ["resting", 3]);
    assert.deepEqual([by.get(busy)?.status, by.get(busy)?.miss], ["active", 0]);
  });

  test("클로즈베타 기수는 활동이 없어도 유지 판정을 하지 않아 활동 중 그대로이고 알림도 없다", async () => {
    await setSetting("foundingCheckedMonth", "");
    const firstDay = new Date(`${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 7)}-01T03:00:00+09:00`);
    const beta = await newUser({ creatorGrade: "sprout", foundingStatus: "active", foundingCohort: CLOSED_BETA_COHORT, foundingMissMonths: 2 });
    const late = await newUser({ creatorGrade: "sprout", foundingStatus: "active", foundingCohort: null, foundingMissMonths: 2 });
    await newCharacter(beta, { publishedAt: new Date(firstDay.getTime() - 200 * DAY) });
    await newCharacter(late, { publishedAt: new Date(firstDay.getTime() - 200 * DAY) });
    assert.ok(await checkFoundingMonthly(firstDay));
    const rows = await db.select({ id: user.id, status: user.foundingStatus, miss: user.foundingMissMonths }).from(user);
    const by = new Map(rows.map((r) => [r.id, r]));
    assert.deepEqual([by.get(beta)?.status, by.get(beta)?.miss], ["active", 2]);
    assert.deepEqual([by.get(late)?.status, by.get(late)?.miss], ["resting", 3]);
    const notices = await db.select({ id: notifications.id }).from(notifications).where(eq(notifications.userId, beta));
    assert.equal(notices.length, 0);
  });

  test("선착순 모집 기간·정원 안이면 처음 공개한 제작자를 받는다", async () => {
    const writer = await newUser({ creatorGrade: "sprout" });
    await setSetting("foundingEnrollUntil", "");
    assert.equal(await maybeEnrollFounding(writer), false, "마감일이 비어 있으면 받지 않는다");
    await setSetting("foundingEnrollUntil", "2999-12-31");
    await setSetting("foundingCap", 100_000);
    assert.equal(await maybeEnrollFounding(writer), true);
    assert.equal(await maybeEnrollFounding(writer), false, "이미 파운딩이면 다시 받지 않는다");
    await setSetting("foundingEnrollUntil", "");
  });
});

describe("테스트 결제와 제작자 수익", () => {
  test("퍼스트페이 개발계로 충전한 크라운으로 대화해도 제작자 수익이 생기지 않는다", async () => {
    const creator = await newUser({ creatorGrade: "rising" });
    const characterId = await newCharacter(creator);
    const fan = await newUser();
    const id = `ord_${nanoid(24)}`;
    await db.insert(orders).values({ id, userId: fan, kind: "charge", productId: "drip-1000", orderName: "충전", amount: 1000, provider: "firstpay_test" });
    await fulfillOrder(id);
    await spendPoints(fan, 500, "chat", "대화", { characterId });
    const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    await settleCreatorEarnings(day);
    const [earned] = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId));
    assert.equal(earned.paidSpent, 0);
    assert.equal(earned.bonusSpent, 500);
    assert.equal(earned.stars, 0);
  });
});

describe("팬 유입 보상", () => {
  test("제작자 링크로 가입한 사람이 실결제하면 첫 결제부터 결제액의 5%를 스타로 준다", async () => {
    const creator = await newUser({ creatorGrade: "sprout" });
    const fan = await newUser();
    await db.insert(referrals).values({ refereeId: fan, referrerId: creator });
    for (let i = 0; i < 2; i++) {
      const id = `ord_${nanoid(24)}`;
      await db.insert(orders).values({ id, userId: fan, kind: "charge", productId: "drip-10000", orderName: "충전", amount: 10000, provider: "mock" });
      await fulfillOrder(id);
    }
    const stars = await db
      .select({ amount: starTransactions.amount })
      .from(starTransactions)
      .where(and(eq(starTransactions.userId, creator), eq(starTransactions.type, "fan")));
    assert.deepEqual(
      stars.map((s) => s.amount),
      [500, 500],
    );
    const [ref] = await db.select().from(referrals).where(eq(referrals.refereeId, fan));
    assert.ok(ref.fanUntil && ref.fanUntil.getTime() > Date.now() + 150 * DAY, "6개월 뒤까지");
    const referral = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, creator), eq(pointTransactions.type, "referral")));
    assert.equal(referral.length, 1, "친구 초대 보상도 함께 받는다");
  });
});

describe("첫 공개 지원금", () => {
  test("기간에 공개한 작품이 14일 안 유료 대화 300회·고유 이용자 10명을 넘으면 한 번만 준다", async () => {
    const creator = await newUser({ creatorGrade: "sprout" });
    const characterId = await newCharacter(creator, { isExclusive: true, publishedAt: new Date(Date.now() - 3 * DAY) });
    const fans = await Promise.all(Array.from({ length: 10 }, () => newUser()));
    await db.insert(pointTransactions).values(
      Array.from({ length: 300 }, (_, i) => ({
        userId: fans[i % 10],
        amount: -60,
        bonusAmount: 0,
        balanceAfter: 0,
        type: "chat",
        characterId,
        createdAt: new Date(Date.now() - 2 * DAY),
      })),
    );
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    await setSetting("firstPublishGrantFrom", "");
    assert.equal(await settleCreatorGrants(), null, "기간이 없으면 주지 않는다");
    await setSetting("firstPublishGrantFrom", "2000-01-01");
    await setSetting("firstPublishGrantUntil", today);
    await settleCreatorGrants();
    await settleCreatorGrants();
    const rows = await db.select().from(creatorGrants).where(eq(creatorGrants.characterId, characterId));
    assert.deepEqual(
      rows.map((r) => [r.kind, r.stars]),
      [["first", 50_000]],
    );
    await setSetting("firstPublishGrantFrom", "");
  });
});

describe("Codex 리뷰 반영", () => {
  test("첫 공개 지원금 조건은 환불된 대화를 빼고 센다", async () => {
    const creator = await newUser({ creatorGrade: "sprout" });
    const characterId = await newCharacter(creator, { publishedAt: new Date(Date.now() - 3 * DAY) });
    const fans = await Promise.all(Array.from({ length: 10 }, () => newUser()));
    const at = new Date(Date.now() - 2 * DAY);
    const tx = (userId: string, type: string, amount: number) => ({ userId, amount, bonusAmount: 0, balanceAfter: 0, type, characterId, createdAt: at });
    // 300회 차감했지만 그중 20회는 실패로 돌려받았다 → 280회
    await db.insert(pointTransactions).values([
      ...Array.from({ length: 300 }, (_, i) => tx(fans[i % 10], "chat", -60)),
      ...Array.from({ length: 20 }, (_, i) => tx(fans[i % 10], "refund", 60)),
    ]);
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    await setSetting("firstPublishGrantFrom", "2000-01-01");
    await setSetting("firstPublishGrantUntil", today);
    await settleCreatorGrants();
    assert.equal((await db.select().from(creatorGrants).where(eq(creatorGrants.characterId, characterId))).length, 0);
    await setSetting("firstPublishGrantFrom", "");
  });

  test("월간 판정이 중간에 실패하면 '이 달 판정함' 표시도 되돌아가 다시 판정한다", async () => {
    await setSetting("foundingCheckedMonth", "");
    const firstDay = new Date(`${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 7)}-01T03:00:00+09:00`);
    const id = await newUser({ creatorGrade: "sprout", foundingStatus: "active", foundingMissMonths: 0 });
    await newCharacter(id, { publishedAt: new Date(firstDay.getTime() - 200 * DAY) });
    // 트랜잭션 안에서 실패를 흉내 낸다(db는 실제 연결을 가리키는 Proxy라 실제 객체의 transaction을 바꾼다)
    const real = getDb() as unknown as { transaction: (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown> };
    const original = real.transaction;
    real.transaction = (fn) =>
      original.call(real, async (tx: unknown) => {
        await fn(tx);
        throw new Error("boom");
      });
    try {
      await assert.rejects(checkFoundingMonthly(firstDay));
    } finally {
      real.transaction = original;
    }
    const [after] = await db.select({ miss: user.foundingMissMonths }).from(user).where(eq(user.id, id));
    assert.equal(after.miss, 0, "실패한 판정은 개월 수를 세지 않는다");
    assert.ok(await checkFoundingMonthly(new Date(firstDay.getTime() + DAY)), "다음 날(2일)에 다시 판정한다");
    const [done] = await db.select({ miss: user.foundingMissMonths }).from(user).where(eq(user.id, id));
    assert.equal(done.miss, 1);
  });
});
