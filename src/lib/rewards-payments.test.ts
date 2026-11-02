import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { orders, pointLots, pointTransactions, referrals, user } from "@/db/schema";
import { REFERRAL_REWARD } from "@/lib/config";
import { getWallet, grantPoints, partialSpend, refundPoints, spendPoints, InsufficientPointsError } from "@/lib/points";
import { setSetting } from "@/lib/settings";
import { countsAsRealPayment, fulfillOrder } from "./payments";

/*
 * 정책안 v2.8 리워드·결제 테스트: 개발용 드립 차감 규칙, 첫 실결제 초대 보상, 충전 스텝업과 보너스 합산 상한.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function newUser() {
  const id = `u_${nanoid(10)}`;
  await db.insert(user).values({ id, name: `테스터${id.slice(-3)}`, email: `${id}@t.io`, emailVerified: true });
  return id;
}

/** 결제가 끝나기 직전의 충전 주문 (모의 결제는 개발 환경에서 실결제로 센다) */
async function pendingCharge(userId: string, productId: string, amount: number, provider = "mock") {
  const id = `ord_${nanoid(24)}`;
  await db.insert(orders).values({ id, userId, kind: "charge", productId, orderName: "충전", amount, provider });
  return id;
}

const referralGrants = async (userId: string) =>
  (await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, userId), eq(pointTransactions.type, "referral")))).length;

describe("개발용 드립 (작가 지원)", () => {
  test("대화·이미지(paidOnly)에는 쓰이고 후원(cashOnly)에는 쓰이지 않으며, 거래 원장에는 보너스 몫으로 남는다", async () => {
    const id = await newUser();
    await grantPoints(id, 300, "admin", "개발용", { kind: "dev", expiresInDays: 60 });
    assert.deepEqual((({ paid, bonus, dev, imageUsable }) => ({ paid, bonus, dev, imageUsable }))(await getWallet(id)), {
      paid: 0,
      bonus: 0,
      dev: 300,
      imageUsable: 300,
    });
    await assert.rejects(spendPoints(id, 100, "donation", "후원", { cashOnly: true }), InsufficientPointsError);
    const image = await spendPoints(id, 120, "image", "이미지", { paidOnly: true });
    assert.deepEqual([image.paid, image.bonus], [0, 120]);
    const chat = await spendPoints(id, 50, "chat", "대화", { bonusOnly: true });
    assert.equal(chat.bonus, 50);
    const [tx] = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, id), eq(pointTransactions.type, "image")));
    assert.equal(tx.bonusAmount, -120);
  });

  test("보너스 → 개발용 → 충전 순으로 쓰고, 부분 환불은 나중에 쓴 묶음(충전)부터 같은 종류로 돌려준다", async () => {
    const id = await newUser();
    await grantPoints(id, 100, "charge", "충전", { kind: "paid" });
    await grantPoints(id, 100, "admin", "개발용", { kind: "dev", expiresInDays: 60 });
    const spent = await spendPoints(id, 150, "image", "이미지 3장", { paidOnly: true });
    assert.deepEqual(
      spent.lots?.map((l) => [l.kind, l.take]),
      [
        ["dev", 100],
        ["paid", 50],
      ],
    );
    await refundPoints(id, partialSpend(spent, 80), "이미지 실패 환불");
    const wallet = await getWallet(id);
    assert.deepEqual([wallet.paid, wallet.dev], [100, 30]);
    const lots = await db.select().from(pointLots).where(eq(pointLots.userId, id));
    assert.equal(lots.length, 2, "새 묶음을 만들지 않고 쓴 묶음에 되돌린다");
  });
});

describe("친구 초대: 첫 실결제 때 양쪽 지급", () => {
  test("코드 등록만으로는 주지 않고, 첫 실결제 때 한 번만 양쪽에 준다", async () => {
    const [referrer, referee] = [await newUser(), await newUser()];
    await db.insert(referrals).values({ refereeId: referee, referrerId: referrer });
    assert.equal(await referralGrants(referee), 0);

    await fulfillOrder(await pendingCharge(referee, "drip-1000", 1000));
    assert.equal(await referralGrants(referee), 1);
    assert.equal(await referralGrants(referrer), 1);
    const [tx] = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, referrer), eq(pointTransactions.type, "referral")));
    assert.equal(tx.amount, REFERRAL_REWARD);

    await fulfillOrder(await pendingCharge(referee, "drip-1000", 1000));
    assert.equal(await referralGrants(referee), 1, "두 번째 결제는 다시 주지 않는다");
  });

  test("퍼스트페이 개발계(가상 승인) 주문은 실결제가 아니라 보상하지 않는다", async () => {
    const [referrer, referee] = [await newUser(), await newUser()];
    await db.insert(referrals).values({ refereeId: referee, referrerId: referrer });
    await fulfillOrder(await pendingCharge(referee, "drip-1000", 1000, "firstpay_test"));
    assert.equal(await referralGrants(referee), 0);
    assert.equal(countsAsRealPayment("firstpay"), true);
    assert.equal(countsAsRealPayment("firstpay_test"), false);
  });
});

describe("충전 스텝업", () => {
  beforeEach(async () => {
    await setSetting("chargeStepUpEnabled", true);
    await setSetting("chargeStepUpRates", "2:2, 3:20");
  });
  after(async () => {
    await setSetting("chargeStepUpEnabled", false);
  });

  test("이달 2번째 충전부터 비율만큼 더 주고, 상품 보너스와 합쳐 결제 금액의 25%를 넘지 않는다", async () => {
    const id = await newUser();
    const first = await pendingCharge(id, "drip-50000", 50000);
    await fulfillOrder(first);
    const second = await pendingCharge(id, "drip-50000", 50000);
    await fulfillOrder(second);
    const third = await pendingCharge(id, "drip-50000", 50000);
    await fulfillOrder(third);
    const bonusOf = async (orderId: string) => (await db.select({ b: orders.bonusAmount }).from(orders).where(eq(orders.id, orderId)))[0].b;
    // 상품 보너스 5,000(10%) · 2번째 +2% = 1,000 · 3번째 +20%는 25% 상한(12,500)에서 상품 보너스를 뺀 7,500까지
    assert.deepEqual([await bonusOf(first), await bonusOf(second), await bonusOf(third)], [5000, 6000, 12500]);
  });
});

describe("친구 초대: 추천인 30일 한도", () => {
  test("한도에 하나 남은 추천인의 친구 둘이 동시에 첫 결제해도 추천인은 한 번만 받는다", async () => {
    const referrer = await newUser();
    // 최근 30일에 보상을 마친 초대 9건(한도 10)
    for (let i = 0; i < 9; i++) {
      const done = await newUser();
      await db.insert(referrals).values({ refereeId: done, referrerId: referrer, rewardedAt: new Date() });
    }
    const [a, b] = [await newUser(), await newUser()];
    await db.insert(referrals).values([
      { refereeId: a, referrerId: referrer },
      { refereeId: b, referrerId: referrer },
    ]);
    await Promise.all([fulfillOrder(await pendingCharge(a, "drip-1000", 1000)), fulfillOrder(await pendingCharge(b, "drip-1000", 1000))]);
    assert.equal(await referralGrants(referrer), 1);
    assert.deepEqual([await referralGrants(a), await referralGrants(b)], [1, 1], "친구는 둘 다 받는다");
  });
});
