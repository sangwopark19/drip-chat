import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { and, eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { betaCreatorRecipients, orders, pointLots, pointTransactions, referrals, user, verification } from "@/db/schema";
import { claimBetaCreatorCrowns, correctBetaCreatorEmail, hasBetaCreatorGrant, redeemBetaCreatorLink, registerBetaCreatorEmails, sendBetaCreatorLink } from "@/lib/beta-creator-crowns";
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

describe("클로즈베타 선정 이메일", () => {
  test("선정 전 가입·미인증·다른 주소로는 지급하지 않고, 인증한 뒤 동시에 요청해도 한 번 지급한다", async () => {
    const id = await newUser();
    const email = `${id}@t.io`;
    assert.equal(await claimBetaCreatorCrowns(id, email), false);
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, id));
    assert.deepEqual(await registerBetaCreatorEmails([email.toUpperCase(), email]), { total: 1, complete: 0, granted: 0 });
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, id));
    const other = await newUser();
    assert.equal(await claimBetaCreatorCrowns(other, email), false);
    const results = await Promise.all([claimBetaCreatorCrowns(id, email), claimBetaCreatorCrowns(id, email)]);
    assert.equal(results.filter(Boolean).length, 1);
    assert.deepEqual(await registerBetaCreatorEmails([email]), { total: 1, complete: 1, granted: 0 });
    const [lot] = await db.select().from(pointLots).where(eq(pointLots.userId, id));
    assert.deepEqual([lot.kind, lot.amount, lot.expiresAt], ["dev", 30_000, null]);
    await db.delete(user).where(eq(user.id, id));
    await db.update(user).set({ email }).where(eq(user.id, other));
    assert.equal(await claimBetaCreatorCrowns(other, email), false);
  });

  test("크라운을 받으면 클로즈베타 1기·활동 중으로 지정하고, 박탈된 계정은 되살리지 않는다", async () => {
    const fresh = await newUser();
    const revoked = await newUser();
    const lateEnroll = await newUser();
    const before = new Date("2026-11-01T00:00:00+09:00");
    await db.update(user).set({ foundingStatus: "revoked" }).where(eq(user.id, revoked));
    await db.update(user).set({ foundingStatus: "resting", foundingMissMonths: 3, foundingSince: before }).where(eq(user.id, lateEnroll));
    await registerBetaCreatorEmails([`${fresh}@t.io`, `${revoked}@t.io`, `${lateEnroll}@t.io`]);
    const rows = await db
      .select({ id: user.id, status: user.foundingStatus, cohort: user.foundingCohort, miss: user.foundingMissMonths, since: user.foundingSince })
      .from(user)
      .where(inArray(user.id, [fresh, revoked, lateEnroll]));
    const by = new Map(rows.map((r) => [r.id, r]));
    assert.deepEqual([by.get(fresh)?.status, by.get(fresh)?.cohort, by.get(fresh)?.miss], ["active", 1, 0]);
    assert.ok(by.get(fresh)?.since);
    assert.deepEqual([by.get(revoked)?.status, by.get(revoked)?.cohort], ["revoked", null]);
    assert.deepEqual([by.get(lateEnroll)?.status, by.get(lateEnroll)?.cohort, by.get(lateEnroll)?.miss], ["active", 1, 0]);
    assert.equal(by.get(lateEnroll)?.since?.getTime(), before.getTime(), "처음 지정된 시각은 그대로 둔다");
  });

  test("기존 인증 계정은 명단 등록 때 지급하며 수동으로 받은 개발용만 기지급으로 인정한다", async () => {
    const manual = await newUser();
    const bonus = await newUser();
    await grantPoints(manual, 30_000, "admin", "운영자 지급(개발용): 제작자 크라운", { kind: "dev" });
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, manual));
    await grantPoints(bonus, 30_000, "admin", "운영자 지급(보너스): 제작자 크라운", { kind: "bonus" });
    assert.deepEqual(await registerBetaCreatorEmails([`${manual}@t.io`, `${bonus}@t.io`]), { total: 2, complete: 2, granted: 1 });
    assert.equal((await getWallet(manual)).dev, 30_000);
    assert.equal((await getWallet(bonus)).dev, 30_000);
    const [record] = await db.select().from(betaCreatorRecipients).where(eq(betaCreatorRecipients.grantedUserId, manual));
    assert.ok(record.grantedAt);
  });

  test("다른 로그인 주소의 수령 링크는 요청 계정만 쓸 수 있고 정정·만료·기지급을 구분한다", async () => {
    const actor = await newUser();
    const other = await newUser();
    const application = "first-application@example.test";
    const corrected = "corrected-application@example.test";
    const second = "second-application@example.test";
    await registerBetaCreatorEmails([application, second]);
    const sent: string[] = [];
    const realFetch = globalThis.fetch;
    const oldKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "fixture-mail";
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.resend.com/emails");
      const mail = JSON.parse(String(init?.body));
      const token = /#claim=([A-Za-z0-9_-]{43})/.exec(mail.html)?.[1];
      assert.ok(token);
      sent.push(token);
      return Response.json({ id: "fixture" });
    };
    try {
      await sendBetaCreatorLink(actor, "not-selected@example.test");
      assert.equal(sent.length, 0);
      await sendBetaCreatorLink(actor, application);
      assert.equal(await correctBetaCreatorEmail(application, corrected), true);
      assert.equal(await correctBetaCreatorEmail(application, corrected), true);
      assert.deepEqual(await registerBetaCreatorEmails([application]), { total: 0, complete: 0, granted: 0 });
      assert.equal(await redeemBetaCreatorLink(actor, sent[0]), false);
      assert.equal(await correctBetaCreatorEmail(corrected, second), false);
      await sendBetaCreatorLink(actor, corrected);
      const valid = sent.at(-1)!;
      assert.equal(await redeemBetaCreatorLink(other, valid), false);
      assert.equal(await hasBetaCreatorGrant(actor), false);
      const claims = await Promise.all([redeemBetaCreatorLink(actor, valid), redeemBetaCreatorLink(actor, valid)]);
      assert.equal(claims.filter(Boolean).length, 1);
      assert.equal(await hasBetaCreatorGrant(actor), true);
      assert.equal((await getWallet(actor)).dev, 30_000);
      assert.equal(await correctBetaCreatorEmail(corrected, application), false);
      await sendBetaCreatorLink(actor, second);
      assert.equal(sent.length, 2);
      await sendBetaCreatorLink(other, second);
      await db.update(verification).set({ expiresAt: new Date(0) }).where(eq(verification.identifier, "beta-creator-link:" + other));
      assert.equal(await redeemBetaCreatorLink(other, sent.at(-1)!), false);
      await grantPoints(other, 30_000, "admin", "운영자 지급(개발용): 제작자 크라운", { kind: "dev" });
      await sendBetaCreatorLink(other, second);
      assert.equal(await redeemBetaCreatorLink(other, sent.at(-1)!), true);
      assert.equal((await getWallet(other)).dev, 30_000);
    } finally {
      globalThis.fetch = realFetch;
      if (oldKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = oldKey;
    }
  });
});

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

describe("개발용 드립 (제작자 지원)", () => {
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

describe("청구되지 않은 테스트 결제의 충전 크라운", () => {
  const chargeLots = (userId: string) =>
    db.select().from(pointLots).where(and(eq(pointLots.userId, userId), eq(pointLots.source, "charge"), eq(pointLots.amount, 1000)));

  test("퍼스트페이 개발계 충전은 개발용(만료 없음)으로 들어가 대화에는 쓰고 후원에는 못 쓴다", async () => {
    const id = await newUser();
    await fulfillOrder(await pendingCharge(id, "drip-1000", 1000, "firstpay_test"));
    const [lot] = await chargeLots(id);
    assert.equal(lot.kind, "dev");
    assert.equal(lot.expiresAt, null);
    const [tx] = await db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, id), eq(pointTransactions.type, "charge")));
    assert.equal(tx.bonusAmount, 1000);
    await assert.rejects(spendPoints(id, 100, "donation", "후원", { cashOnly: true }), InsufficientPointsError);
    assert.equal((await spendPoints(id, 100, "chat", "대화")).paid, 0);
  });

  test("운영 빌드의 모의 결제 충전도 개발용으로 들어간다", async (t) => {
    const env = process.env as Record<string, string | undefined>;
    const before = env.NODE_ENV;
    env.NODE_ENV = "production";
    t.after(() => {
      env.NODE_ENV = before;
    });
    const id = await newUser();
    await fulfillOrder(await pendingCharge(id, "drip-1000", 1000, "mock"));
    assert.equal((await chargeLots(id))[0].kind, "dev");
  });

  test("실결제 충전은 그대로 유료로 들어간다", async () => {
    const id = await newUser();
    await fulfillOrder(await pendingCharge(id, "drip-1000", 1000, "firstpay"));
    assert.equal((await chargeLots(id))[0].kind, "paid");
    assert.equal((await spendPoints(id, 100, "donation", "후원", { cashOnly: true })).paid, 100);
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
