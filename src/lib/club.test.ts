import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { clubRewards, orders, pointTransactions, user } from "@/db/schema";
import { canUseEarlyModel, checkClubMonthly, claimFreeSceneImage, grantBirthdayRewards, refreshClubTier, touchActivity } from "@/lib/club";
import { nextTier, tierForAmount } from "@/lib/club-tiers";
import { kstDay } from "@/lib/points";
import { setSetting } from "@/lib/settings";

/*
 * 아른 클럽 테스트: 90일 실결제 등급, 승급 축하, 월간 심사(유예 뒤 한 단계 하향)·페이백(페이백 위크 2배·25% 상한), 생일 선물,
 * 무료 장면 이미지, 선공개 모델, 웰컴백. 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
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
  await db.insert(user).values({ id, name: "회원", email: `${id}@t.io`, emailVerified: true, ...patch });
  return id;
}

async function paid(userId: string, amount: number, paidAt: Date, provider = "mock", bonusAmount = 0) {
  await db.insert(orders).values({
    id: `ord_${nanoid(24)}`,
    userId,
    kind: "charge",
    productId: "drip-10000",
    orderName: "충전",
    amount,
    provider,
    status: "paid",
    paidAt,
    bonusAmount,
  });
}

const rewards = async (userId: string) => (await db.select().from(clubRewards).where(eq(clubRewards.userId, userId))).map((r) => [r.key, r.amount]);

describe("등급표", () => {
  test("90일 결제액으로 공작까지 오르고 대공은 초청제다", () => {
    assert.deepEqual([0, 9_999, 10_000, 300_000, 3_000_000, 20_000_000].map(tierForAmount), ["knight", "knight", "baron", "earl", "duke", "duke"]);
    assert.deepEqual(nextTier("baron", 40_000)?.remaining, 60_000);
    assert.equal(nextTier("duke", 5_000_000), null);
  });
});

describe("승급·심사·페이백", () => {
  test("실결제하면 바로 오르고, 처음 닿은 등급마다 승급 축하를 한 번 준다(개발계 결제는 세지 않는다)", async () => {
    const id = await newUser();
    await paid(id, 500_000, new Date(), "firstpay_test");
    assert.equal(await refreshClubTier(id), "knight");
    await paid(id, 120_000, new Date());
    assert.equal(await refreshClubTier(id), "viscount");
    assert.deepEqual((await rewards(id)).sort(), [
      ["promotion:baron", 1_000],
      ["promotion:viscount", 3_000],
    ]);
    await refreshClubTier(id);
    assert.equal((await rewards(id)).length, 2, "다시 불러도 한 번만");
  });

  test("월간 심사는 기준 미달이면 유예, 다음 달에도 미달이면 한 단계 내리고, 지난달 결제분 페이백을 준다(페이백 위크 2배·25% 상한)", async () => {
    const lastMonth = (() => {
      const d = new Date(`${kstDay().slice(0, 7)}-01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - 1);
      return d.toISOString().slice(0, 7);
    })();
    const firstDay = new Date(`${kstDay().slice(0, 7)}-01T03:00:00+09:00`);
    const weekDay = `${lastMonth}-10`;
    const member = await newUser({ clubTier: "viscount", clubBestTier: "viscount" });
    // 지난달 결제: 페이백 위크 안 10만 원(상품 보너스 2만), 밖 5만 원 — 자작 페이백 2%
    await paid(member, 100_000, new Date(`${weekDay}T12:00:00+09:00`), "mock", 20_000);
    await paid(member, 50_000, new Date(`${lastMonth}-20T12:00:00+09:00`));
    const lapsed = await newUser({ clubTier: "earl", clubBestTier: "earl", clubGrace: true });

    await setSetting("paybackWeekStart", weekDay);
    await setSetting("paybackWeekEnd", weekDay);
    await setSetting("clubCheckedMonth", "");
    const result = await checkClubMonthly(firstDay);
    assert.ok(result);
    const [m] = await db.select({ tier: user.clubTier, grace: user.clubGrace }).from(user).where(eq(user.id, member));
    const [l] = await db.select({ tier: user.clubTier }).from(user).where(eq(user.id, lapsed));
    // 결제 15만 원은 자작 기준(10만) 이상이라 유지, 결제 없는 백작은 유예 중이라 자작으로 한 단계
    assert.deepEqual([m.tier, m.grace, l.tier], ["viscount", false, "viscount"]);
    // 페이백: 10만×2% = 2,000 + 위크 추가 2,000(상한 25%−20% = 5,000 안) + 5만×2% = 1,000
    assert.deepEqual(await rewards(member), [[`payback:${lastMonth}`, 5_000]]);
    assert.equal(await checkClubMonthly(firstDay), null, "같은 달은 한 번만");
    await setSetting("paybackWeekStart", "");
    await setSetting("paybackWeekEnd", "");
  });
});

describe("생일·무료 이미지·선공개·웰컴백", () => {
  test("오늘이 생일인 남작 이상에게 연 1회 생일 선물을 준다", async () => {
    const today = kstDay();
    const id = await newUser({ clubTier: "baron", birthDate: `1998-${today.slice(5)}` });
    const knight = await newUser({ birthDate: `1998-${today.slice(5)}` });
    await grantBirthdayRewards();
    await grantBirthdayRewards();
    assert.deepEqual(await rewards(id), [[`birthday:${today.slice(0, 4)}`, 500]]);
    assert.deepEqual(await rewards(knight), []);
  });

  test("자작은 이달 무료 장면 이미지 10장을 쓰고, 실패하면 돌려받는다", async () => {
    const id = await newUser({ clubTier: "viscount" });
    assert.equal(await claimFreeSceneImage(id, "knight"), null);
    const claims = [];
    for (let i = 0; i < 10; i++) claims.push(await claimFreeSceneImage(id, "viscount"));
    assert.ok(claims.every(Boolean));
    assert.equal(await claimFreeSceneImage(id, "viscount"), null);
    await claims[0]!.release();
    assert.ok(await claimFreeSceneImage(id, "viscount"));
  });

  test("선공개 모델은 기간 동안 그 등급 이상만 쓴다", () => {
    const early = { earlyTier: "marquis", earlyUntil: new Date(Date.now() + DAY) };
    assert.deepEqual([canUseEarlyModel(early, "earl"), canUseEarlyModel(early, "marquis"), canUseEarlyModel({ ...early, earlyUntil: new Date(Date.now() - DAY) }, "knight")], [
      false,
      true,
      true,
    ]);
  });

  test("14일 넘게 쉬다 돌아오면 웰컴백이 켜져 있을 때 3일 혜택이 열린다", async () => {
    await setSetting("welcomeBackEnabled", true);
    const id = await newUser({ lastActiveAt: new Date(Date.now() - 20 * DAY) });
    await touchActivity(id);
    const [row] = await db.select({ until: user.welcomeBackUntil }).from(user).where(eq(user.id, id));
    assert.ok(row.until && row.until.getTime() > Date.now() + 2 * DAY);
    await setSetting("welcomeBackEnabled", false);
    const tx = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, id)));
    assert.equal(tx.length, 0, "혜택은 출석할 때 받는다");
  });
});
