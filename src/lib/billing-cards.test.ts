import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, afterEach, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { autoRecharges, billingCards, notifications, orders, user } from "@/db/schema";
import { getBalance } from "@/lib/points";
import {
  completeBillingCardReturn,
  purgeRemovedBillingCards,
  removeBillingCards,
  startBillingCardRegistration,
  type BillingCardReturn,
} from "./billing-cards";
import { firstPayIssueDate } from "./firstpay";
import { completeFirstPayReturn, maybeAutoRecharge, recoverStaleFirstPayOrders } from "./payments";

/*
 * 퍼스트페이 정기결제(빌키) 테스트: 카드 등록 결과 처리, 자동 충전 승인·거절·불명(승인 취소), 카드 삭제.
 * 메모리 PGlite에 실제 마이그레이션을 적용하고, 결제사 API는 fetch를 바꿔 흉내 낸다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.FIRSTPAY_ENV;
delete process.env.FIRSTPAY_TEST_EMAILS;
process.env.FIRSTPAY_MX_ID = "testcorp";
process.env.FIRSTPAY_PASS_KEY = "pass-key";

const DEV = "https://dev.firstpay.co.kr";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

type Call = { url: string; body: Record<string, unknown> };
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** 결제사 API 흉내: 주소별 응답을 정하고 호출을 기록한다 */
function mockFirstPay(handler: (call: Call) => unknown) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> };
    calls.push(call);
    const reply = handler(call);
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return calls;
}

const replied = (replyCode: string, data: Record<string, unknown> = {}) => ({ code: "200", message: "정상처리", data: { replyCode, ...data } });

async function newUser() {
  const id = `u_${nanoid(10)}`;
  const email = `${id}@t.io`;
  await db.insert(user).values({ id, name: "테스터", email });
  return { id, name: "테스터", email, role: "user" };
}

async function pendingCard(userId: string) {
  const custNo = `bk_${nanoid(24)}`;
  await db.insert(billingCards).values({ userId, provider: "firstpay", mxId: "testcorp", custNo, agreedAt: new Date() });
  return custNo;
}

async function activeCard(userId: string, mxId = "testcorp") {
  const billKey = `BK${nanoid(20)}`;
  await db.insert(billingCards).values({
    userId,
    provider: "firstpay",
    mxId,
    custNo: `bk_${nanoid(24)}`,
    status: "active",
    billKey,
    issuer: "현대카드",
    cardNo: "5310-****-****-****",
    agreedAt: new Date(),
    registeredAt: new Date(),
  });
  return billKey;
}

/** 카드 등록 창이 returnUrl로 보내는 성공 결과 (hashData = SHA256(custNo + billKey + passKey)) */
function registered(custNo: string, patch: Partial<BillingCardReturn> = {}): BillingCardReturn {
  const billKey = patch.billKey ?? `BK${nanoid(20)}`;
  return {
    code: "0000",
    message: "",
    mxId: "testcorp",
    custNo,
    billKey,
    hashData: sha256(custNo + billKey + "pass-key"),
    issCd: "04",
    cardNo: "5310",
    viewCardNo: "5310-12**-****-****",
    checkYn: "N",
    ...patch,
  };
}

const cardsOf = (userId: string) => db.select().from(billingCards).where(eq(billingCards.userId, userId));
const cardByCustNo = async (custNo: string) => (await db.select().from(billingCards).where(eq(billingCards.custNo, custNo)))[0];
const settingOf = async (userId: string) => (await db.select().from(autoRecharges).where(eq(autoRecharges.userId, userId)))[0];
const autoOrdersOf = (userId: string) => db.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.auto, true)));

async function enableAutoRecharge(userId: string) {
  await db.insert(autoRecharges).values({ userId, enabled: true, threshold: 1000, productId: "drip-5000" });
}

/** 1분 재시도 간격이 지난 것처럼 만든다 */
async function rewindAutoRecharge(userId: string) {
  await db.update(autoRecharges).set({ lastChargedAt: new Date(Date.now() - 5 * 60_000) }).where(eq(autoRecharges.userId, userId));
}

const approvedFor = (call: Call) =>
  replied("0000", { replyMessage: "정상승인", tid: `TID${nanoid(6)}`, mxIssueNo: call.body.mxIssueNo, amount: call.body.amount, issName: "현대" });

describe("카드 등록 시작", () => {
  test("회원번호 해시(mxId+custNo+passKey)로 카드 등록 창을 받고, 끝나지 않은 이전 등록 시도는 지운다", async () => {
    const u = await newUser();
    const stale = await pendingCard(u.id);
    const calls = mockFirstPay(() => ({ code: "0000", data: { forwardUrl: `${DEV}/bill_pc/abc`, forwardMUrl: `${DEV}/bill_mob/abc` } }));
    const urls = await startBillingCardRegistration(u, "https://example.com/api/payments/firstpay/billing/return");
    assert.deepEqual(urls, { pcUrl: `${DEV}/bill_pc/abc`, mobileUrl: `${DEV}/bill_mob/abc` });

    const rows = await cardsOf(u.id);
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].custNo, stale);
    assert.equal(rows[0].status, "pending");
    assert.ok(rows[0].agreedAt);
    assert.equal(calls[0].url, `${DEV}/payments_bill_url`);
    assert.equal(calls[0].body.custNo, rows[0].custNo);
    assert.ok(String(rows[0].custNo).length <= 32);
    assert.equal(calls[0].body.callHash, sha256(`testcorp${rows[0].custNo}pass-key`));
    assert.equal(calls[0].body.resultView, false);
  });

  test("결제사가 창 주소를 주지 않으면 등록 시도를 지운다", async () => {
    const u = await newUser();
    mockFirstPay(() => ({ code: "9010", message: "Hash 데이터 검증 실패", data: null }));
    await assert.rejects(startBillingCardRegistration(u, "https://example.com/r"));
    assert.equal((await cardsOf(u.id)).length, 0);
  });
});

describe("카드 등록 결과", () => {
  test("해시가 맞지 않으면 카드를 저장하지 않는다", async () => {
    const u = await newUser();
    const custNo = await pendingCard(u.id);
    const calls = mockFirstPay(() => assert.fail("결제사에 요청하면 안 된다"));
    const result = await completeBillingCardReturn(registered(custNo, { hashData: sha256("forged") }));
    assert.equal(!result.ok && result.code, "INVALID_RESULT");
    const row = await cardByCustNo(custNo);
    assert.equal(row.status, "pending");
    assert.equal(row.billKey, null);
    assert.equal(calls.length, 0);
  });

  test("다른 가맹점 결과는 받지 않는다", async () => {
    const u = await newUser();
    const custNo = await pendingCard(u.id);
    const result = await completeBillingCardReturn(registered(custNo, { mxId: "othercorp" }));
    assert.equal(!result.ok && result.code, "INVALID_RESULT");
    assert.equal((await cardByCustNo(custNo)).status, "pending");
  });

  test("등록하면 카드사·가린 번호를 저장하고, 같은 결과가 다시 와도 한 번만 바꾼다", async () => {
    const u = await newUser();
    const custNo = await pendingCard(u.id);
    const calls = mockFirstPay(() => assert.fail("이전 카드가 없으니 결제사에 요청하지 않는다"));
    const input = registered(custNo, { checkYn: "Y" });

    assert.deepEqual(await completeBillingCardReturn(input), { ok: true });
    const row = await cardByCustNo(custNo);
    assert.equal(row.status, "active");
    assert.equal(row.billKey, input.billKey);
    assert.equal(row.issuer, "현대카드");
    assert.equal(row.cardNo, "5310-12**-****-****");
    assert.equal(row.checkCard, true);
    assert.ok(row.registeredAt);

    assert.deepEqual(await completeBillingCardReturn(input), { ok: true });
    assert.equal((await cardsOf(u.id)).length, 1);
    assert.equal(calls.length, 0);
  });

  test("가리지 않은 카드번호가 오면 앞 4자리만 남긴다", async () => {
    const u = await newUser();
    const custNo = await pendingCard(u.id);
    await completeBillingCardReturn(registered(custNo, { viewCardNo: "5310123456781234" }));
    assert.equal((await cardByCustNo(custNo)).cardNo, "5310-****-****-****");
  });

  test("새 카드를 등록하면 쓰던 카드는 결제사에서 빌키를 지우고, 이전 실패 기록을 지운다", async () => {
    const u = await newUser();
    const oldKey = await activeCard(u.id);
    await db.insert(autoRecharges).values({ userId: u.id, enabled: true, threshold: 1000, productId: "drip-5000", failCount: 2 });
    const custNo = await pendingCard(u.id);
    const calls = mockFirstPay(() => replied("0000"));

    assert.deepEqual(await completeBillingCardReturn(registered(custNo)), { ok: true });
    const rows = await cardsOf(u.id);
    assert.deepEqual(
      rows.map((r) => [r.custNo, r.status]),
      [[custNo, "active"]],
    );
    assert.deepEqual(calls.map((c) => [c.url, c.body.billKey, c.body.callHash]), [[`${DEV}/bill/delete`, oldKey, sha256(`testcorp${oldKey}pass-key`)]]);
    assert.equal((await settingOf(u.id)).failCount, 0);
  });

  test("결제사 삭제가 실패하면 쓰던 카드는 removed로 남고, 정기 작업이 다시 지운다", async () => {
    const u = await newUser();
    const oldKey = await activeCard(u.id);
    const custNo = await pendingCard(u.id);
    mockFirstPay(() => replied("9999", { replyMessage: "시스템 오류" }));
    assert.deepEqual(await completeBillingCardReturn(registered(custNo)), { ok: true });
    const removed = (await cardsOf(u.id)).find((r) => r.billKey === oldKey);
    assert.equal(removed?.status, "removed");
    assert.equal((await cardByCustNo(custNo)).status, "active");

    const calls = mockFirstPay(() => replied("0000"));
    assert.ok((await purgeRemovedBillingCards()) >= 1);
    assert.ok(calls.some((c) => c.body.billKey === oldKey));
    assert.equal((await cardsOf(u.id)).length, 1);
  });

  test("고객이 등록을 취소하면(9000) 카드를 바꾸지 않는다", async () => {
    const u = await newUser();
    const oldKey = await activeCard(u.id);
    const custNo = await pendingCard(u.id);
    const calls = mockFirstPay(() => assert.fail("결제사에 요청하면 안 된다"));
    const result = await completeBillingCardReturn({
      ...registered(custNo),
      code: "9000",
      message: "고객 등록 취소",
      custNo: "",
      billKey: "",
      hashData: "",
    });
    assert.deepEqual(result, { ok: false, code: "9000", message: "고객 등록 취소" });
    assert.equal((await cardsOf(u.id)).find((r) => r.status === "active")?.billKey, oldKey);
    assert.equal(calls.length, 0);
  });

  test("등록 시도가 없는 빌키는 결제사에서 지운다", async () => {
    const input = registered(`bk_${nanoid(24)}`);
    const calls = mockFirstPay(() => replied("0000"));
    const result = await completeBillingCardReturn(input);
    assert.equal(!result.ok && result.code, "REGISTRATION_NOT_FOUND");
    assert.deepEqual(calls.map((c) => [c.url, c.body.billKey]), [[`${DEV}/bill/delete`, input.billKey]]);
    assert.equal((await db.select().from(billingCards).where(eq(billingCards.billKey, input.billKey))).length, 0);
  });

  test("등록 시도가 없는 빌키를 결제사에서 못 지우면 정리 행을 남겨 정기 작업이 다시 지운다", async () => {
    // 다른 창에서 등록을 다시 시작해 처음 등록 시도 행이 지워진 뒤, 처음 창의 결과가 늦게 온 경우
    const u = await newUser();
    const first = await pendingCard(u.id);
    await db.delete(billingCards).where(eq(billingCards.custNo, first));
    const input = registered(first);
    mockFirstPay(() => new Error("timeout"));
    const result = await completeBillingCardReturn(input);
    assert.equal(!result.ok && result.code, "REGISTRATION_NOT_FOUND");
    const [kept] = await db.select().from(billingCards).where(eq(billingCards.billKey, input.billKey));
    assert.equal(kept?.status, "removed");

    const calls = mockFirstPay(() => replied("0000"));
    assert.ok((await purgeRemovedBillingCards()) >= 1);
    assert.ok(calls.some((c) => c.url === `${DEV}/bill/delete` && c.body.billKey === input.billKey));
    assert.equal((await db.select().from(billingCards).where(eq(billingCards.billKey, input.billKey))).length, 0);
  });
});

describe("자동 충전 (정기결제 승인)", () => {
  test("잔액이 기준보다 적으면 등록 카드 빌키로 승인하고 지급한다", async () => {
    const u = await newUser();
    const billKey = await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay(approvedFor);

    await maybeAutoRecharge(u, 500);
    const [order] = await autoOrdersOf(u.id);
    assert.equal(order.status, "paid");
    assert.equal(order.provider, "firstpay_test");
    assert.equal(order.amount, 5000);
    assert.equal(order.method, "신용카드 (현대)");
    assert.equal(await getBalance(u.id), 5250);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${DEV}/bill/approval`);
    assert.equal(calls[0].body.billKey, billKey);
    assert.equal(calls[0].body.mxIssueNo, order.id);
    assert.equal(calls[0].body.mxIssueDate, firstPayIssueDate(order.createdAt));
    assert.equal(calls[0].body.callHash, sha256(`testcorp${order.id}5000pass-key`));
    assert.equal(calls[0].body.email, u.email);
    const setting = await settingOf(u.id);
    assert.equal(setting.failCount, 0);
    assert.ok(setting.lastChargedAt);
  });

  test("잔액이 기준 이상이거나 1분 안에 다시 부르면 결제하지 않는다", async () => {
    const u = await newUser();
    await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay(approvedFor);
    await maybeAutoRecharge(u, 1000);
    assert.equal(calls.length, 0);
    await maybeAutoRecharge(u, 500);
    await maybeAutoRecharge(u, 400);
    assert.equal(calls.length, 1);
  });

  test("답변이 동시에 끝나 함께 불러도 한 번만 결제한다", async () => {
    const u = await newUser();
    await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay(approvedFor);
    await Promise.all([maybeAutoRecharge(u, 500), maybeAutoRecharge(u, 500), maybeAutoRecharge(u, 500)]);
    assert.equal(calls.length, 1);
    assert.equal((await autoOrdersOf(u.id)).length, 1);
  });

  test("등록 카드가 없거나 다른 가맹점에서 발급한 카드면 결제하지 않는다", async () => {
    const u = await newUser();
    await activeCard(u.id, "othercorp");
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay(approvedFor);
    await maybeAutoRecharge(u, 0);
    assert.equal(calls.length, 0);
    assert.equal((await settingOf(u.id)).lastChargedAt, null);
  });

  test("카드사가 거절하면 실패로 두고 알리며, 3번 연속 실패하면 자동 충전을 끈다", async () => {
    const u = await newUser();
    await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay(() => replied("P759", { replyMessage: "미등록 BILL KEY" }));

    for (let i = 0; i < 3; i++) {
      await maybeAutoRecharge(u, 100);
      await rewindAutoRecharge(u.id);
    }
    assert.equal(calls.length, 3);
    const failed = await autoOrdersOf(u.id);
    assert.deepEqual(
      failed.map((o) => o.status),
      ["failed", "failed", "failed"],
    );
    assert.match(failed[0].failReason ?? "", /P759/);
    assert.equal(await getBalance(u.id), 0);
    const setting = await settingOf(u.id);
    assert.equal(setting.failCount, 3);
    assert.equal(setting.enabled, false);
    const titles = (await db.select().from(notifications).where(eq(notifications.userId, u.id))).map((n) => n.title).sort();
    assert.deepEqual(titles, ["자동 충전 결제에 실패했어요", "자동 충전 결제에 실패했어요", "자동 충전을 껐어요"]);

    // 꺼진 뒤에는 더 결제하지 않는다.
    await maybeAutoRecharge(u, 100);
    assert.equal(calls.length, 3);
  });

  test("승인 결과를 모르면(응답 없음) 승인 취소(bill/cancel)하고 지급하지 않는다", async () => {
    const u = await newUser();
    await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay((call) => (call.url.endsWith("/bill/cancel") ? replied("0000") : new Error("timeout")));

    await maybeAutoRecharge(u, 100);
    const [order] = await autoOrdersOf(u.id);
    assert.equal(order.status, "failed");
    assert.match(order.failReason ?? "", /APPROVAL_UNKNOWN/);
    const cancel = calls.find((c) => c.url === `${DEV}/bill/cancel`);
    assert.ok(cancel, "승인 취소를 보내야 한다");
    assert.equal(cancel.body.mxIssueNo, order.id);
    assert.equal(cancel.body.mxIssueDate, firstPayIssueDate(order.createdAt));
    assert.equal(cancel.body.callHash, sha256(`testcorp${order.id}5000pass-key`));
    assert.equal(calls.filter((c) => c.url === `${DEV}/cancel`).length, 0);
    assert.equal(await getBalance(u.id), 0);
    assert.equal((await settingOf(u.id)).failCount, 1);
  });

  test("통신은 됐는데 거래 결과가 없어도 승인 취소한다", async () => {
    const u = await newUser();
    await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay((call) => (call.url.endsWith("/bill/cancel") ? replied("P502", { replyMessage: "원거래없음" }) : { code: "200", data: null }));
    await maybeAutoRecharge(u, 100);
    const [order] = await autoOrdersOf(u.id);
    assert.equal(order.status, "failed");
    // 취소가 0000이 아니면 결제사 관리 화면에서 확인하도록 사유에 남긴다.
    assert.match(order.failReason ?? "", /P502/);
    assert.equal(calls.filter((c) => c.url.endsWith("/bill/cancel")).length, 1);
  });

  test("승인 도중 멈춘 자동 충전 주문은 정기 작업이 승인 취소로 정리한다", async () => {
    const u = await newUser();
    const [stuck] = await db
      .insert(orders)
      .values({
        id: `ord_${nanoid(24)}`,
        userId: u.id,
        kind: "charge",
        productId: "drip-5000",
        orderName: "드립 5,000 (+250)",
        amount: 5000,
        provider: "firstpay_test",
        auto: true,
        updatedAt: new Date(Date.now() - 10 * 60_000),
      })
      .returning();
    const calls = mockFirstPay(() => replied("0000"));
    assert.ok((await recoverStaleFirstPayOrders()) >= 1);
    assert.deepEqual(
      calls.filter((c) => c.body.mxIssueNo === stuck.id).map((c) => c.url),
      [`${DEV}/bill/cancel`],
    );
    const [row] = await db.select().from(orders).where(eq(orders.id, stuck.id));
    assert.equal(row.status, "failed");
    assert.match(row.failReason ?? "", /승인 취소/);
  });

  test("자동 충전 주문은 결제창 결과(returnUrl)로 처리하지 않는다", async () => {
    const u = await newUser();
    const [order] = await db
      .insert(orders)
      .values({
        id: `ord_${nanoid(24)}`,
        userId: u.id,
        kind: "charge",
        productId: "drip-5000",
        orderName: "드립 5,000 (+250)",
        amount: 5000,
        provider: "firstpay_test",
        auto: true,
      })
      .returning();
    const calls = mockFirstPay(() => assert.fail("결제사에 요청하면 안 된다"));
    const result = await completeFirstPayReturn({
      mxId: "testcorp",
      mxIssueNo: order.id,
      amount: "5000",
      code: "0000",
      message: "",
      fdTid: "FD1",
      approvalUrl: `${DEV}/approval`,
    });
    assert.equal(!result.ok && result.code, "ORDER_NOT_FOUND");
    assert.equal(calls.length, 0);
  });
});

describe("카드 삭제", () => {
  test("카드를 지우면 자동 충전을 끄고 결제사에서 빌키를 지운다", async () => {
    const u = await newUser();
    const billKey = await activeCard(u.id);
    await enableAutoRecharge(u.id);
    const calls = mockFirstPay(() => replied("0000"));
    await removeBillingCards(u.id);
    assert.deepEqual(calls.map((c) => [c.url, c.body.billKey, c.body.callHash]), [[`${DEV}/bill/delete`, billKey, sha256(`testcorp${billKey}pass-key`)]]);
    assert.equal((await cardsOf(u.id)).length, 0);
    assert.equal((await settingOf(u.id)).enabled, false);

    // 지운 뒤에는 자동 충전이 결제하지 않는다.
    const after = mockFirstPay(approvedFor);
    await maybeAutoRecharge(u, 0);
    assert.equal(after.length, 0);
  });

  test("결제사에 이미 없는 빌키(P759)도 지운 것으로 본다", async () => {
    const u = await newUser();
    await activeCard(u.id);
    mockFirstPay(() => replied("P759", { replyMessage: "미등록 BILL KEY" }));
    await removeBillingCards(u.id);
    assert.equal((await cardsOf(u.id)).length, 0);
  });

  test("탈퇴로 연결이 끊긴 카드도 정기 작업이 결제사에서 지운다", async () => {
    const u = await newUser();
    const billKey = await activeCard(u.id);
    await db.delete(user).where(eq(user.id, u.id));
    const calls = mockFirstPay(() => replied("0000"));
    assert.ok((await purgeRemovedBillingCards()) >= 1);
    assert.ok(calls.some((c) => c.body.billKey === billKey));
    assert.equal((await db.select().from(billingCards).where(eq(billingCards.billKey, billKey))).length, 0);
  });
});
