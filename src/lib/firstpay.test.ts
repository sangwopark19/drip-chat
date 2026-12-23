import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, afterEach, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { orders, user } from "@/db/schema";
import { getBalance } from "@/lib/points";
import { cancelFirstPay, firstPayEasyMethods, firstPayIssueDate, requestFirstPayWindow } from "./firstpay";
import { completeFirstPayReturn, paymentProvider, paymentProviderFor, realPaymentsOpen, recoverStaleFirstPayOrders, type FirstPayReturn } from "./payments";

/*
 * 퍼스트페이 결제창 연동 테스트: 메모리 PGlite에 실제 마이그레이션을 적용하고, 결제사 API는 fetch를 바꿔 흉내 낸다.
 * 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.FIRSTPAY_ENV;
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

/** 대기 중인 퍼스트페이(개발계) 주문. claimedMinutesAgo를 주면 그만큼 전에 승인을 맡은 요청이 선점한 주문 */
async function pendingOrder(opts: { productId?: string; amount?: number; claimedMinutesAgo?: number; method?: string } = {}) {
  const userId = `u_${nanoid(10)}`;
  await db.insert(user).values({ id: userId, name: "테스터", email: `${userId}@test.local` });
  const [order] = await db
    .insert(orders)
    .values({
      id: `ord_${nanoid(24)}`,
      userId,
      kind: "charge",
      productId: opts.productId ?? "drip-5000",
      orderName: "드립 5,000 (+250)",
      amount: opts.amount ?? 5000,
      provider: "firstpay_test",
      method: opts.method,
      ...(opts.claimedMinutesAgo === undefined
        ? {}
        : { paymentKey: `FD${nanoid(8)}`, updatedAt: new Date(Date.now() - opts.claimedMinutesAgo * 60_000) }),
    })
    .returning();
  return order;
}

function returned(order: { id: string; amount: number }, patch: Partial<FirstPayReturn> = {}): FirstPayReturn {
  return {
    mxId: "testcorp",
    mxIssueNo: order.id,
    amount: String(order.amount),
    code: "0000",
    message: "",
    fdTid: `FD${nanoid(10)}`,
    approvalUrl: `${DEV}/approval`,
    ...patch,
  };
}

const approved = (order: { id: string; amount: number }, data: Record<string, unknown> = {}) => ({
  code: "200",
  message: "정상처리",
  data: { replyCode: "0000", replyMessage: "정상승인", tid: "TID123", mxIssueNo: order.id, amount: order.amount, issName: "하나", ...data },
});

const orderRow = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];

describe("firstPayIssueDate", () => {
  test("한국 시간 YYYYMMDDHHMMSS로 만든다 (날짜가 넘어가도)", () => {
    assert.equal(firstPayIssueDate(new Date("2026-10-28T00:21:14.900Z")), "20261028092114");
    assert.equal(firstPayIssueDate(new Date("2026-10-27T15:30:00Z")), "20261028003000");
  });
});

describe("결제사 선택", () => {
  test("키가 있으면 퍼스트페이, 개발 빌드에서는 누구나 쓴다", () => {
    assert.equal(paymentProvider(), "firstpay");
    assert.equal(paymentProviderFor(null), "firstpay");
  });

  test("개발계는 실결제가 아니고, FIRSTPAY_ENV=product일 때만 실결제가 열린다", (t) => {
    t.after(() => {
      delete process.env.FIRSTPAY_ENV;
    });
    assert.equal(realPaymentsOpen(), false);
    process.env.FIRSTPAY_ENV = "product";
    assert.equal(realPaymentsOpen(), true);
  });
});

describe("requestFirstPayWindow", () => {
  test("주문 값과 해시(mxId+mxIssueNo+amount+passKey)로 결제창 URL을 받는다", async () => {
    const calls = mockFirstPay(() => ({
      code: "0000",
      data: { forwardUrl: `${DEV}/pay_pc/abc`, forwardMUrl: `${DEV}/pay_mob/abc` },
    }));
    const createdAt = new Date("2026-10-28T00:00:00Z");
    const urls = await requestFirstPayWindow({
      orderId: "ord_x",
      createdAt,
      orderName: "드립 1,000",
      amount: 1000,
      returnUrl: "https://example.com/api/payments/firstpay/return",
    });
    assert.deepEqual(urls, { pcUrl: `${DEV}/pay_pc/abc`, mobileUrl: `${DEV}/pay_mob/abc` });
    assert.equal(calls[0].url, `${DEV}/payments_url`);
    assert.equal(calls[0].body.callHash, sha256("testcorpord_x1000pass-key"));
    assert.equal(calls[0].body.mxIssueDate, "20261028090000");
    assert.equal(calls[0].body.payMethod, "CC");
    assert.equal(calls[0].body.simplepayView, false);
  });

  test("결제창 서버가 아닌 주소가 오면 거절한다", async () => {
    mockFirstPay(() => ({ code: "0000", data: { forwardUrl: "https://evil.example/pay", forwardMUrl: `${DEV}/pay_mob/abc` } }));
    await assert.rejects(
      requestFirstPayWindow({ orderId: "ord_y", createdAt: new Date(), orderName: "x", amount: 1000, returnUrl: "https://example.com/r" }),
    );
  });
});

describe("completeFirstPayReturn", () => {
  test("승인 후 지급하고, 같은 결과가 다시 와도 한 번만 승인한다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay((call) => {
      assert.equal(call.url, `${DEV}/approval`);
      assert.equal(call.body.callHash, sha256(`testcorp${order.id}pass-key`));
      return approved(order);
    });
    const input = returned(order);

    assert.deepEqual(await completeFirstPayReturn(input), { ok: true, orderId: order.id });
    const row = await orderRow(order.id);
    assert.equal(row.status, "paid");
    assert.equal(row.paymentKey, "TID123");
    assert.equal(row.method, "신용카드 (하나)");
    assert.equal(await getBalance(order.userId!), 5250);

    assert.deepEqual(await completeFirstPayReturn(input), { ok: true, orderId: order.id });
    assert.equal(calls.length, 1);
    assert.equal(await getBalance(order.userId!), 5250);
  });

  test("고객이 결제창을 닫으면(9000) 승인 없이 실패로 둔다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay(() => assert.fail("승인을 요청하면 안 된다"));
    const result = await completeFirstPayReturn(returned(order, { code: "9000", message: "고객 취소", fdTid: "", approvalUrl: "" }));
    assert.deepEqual(result, { ok: false, orderId: order.id, code: "9000", message: "고객 취소" });
    assert.equal((await orderRow(order.id)).status, "failed");
    assert.equal(calls.length, 0);
  });

  test("돌아온 금액이 주문과 다르면 승인하지 않는다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay(() => assert.fail("승인을 요청하면 안 된다"));
    const result = await completeFirstPayReturn(returned(order, { amount: "100" }));
    assert.equal(result.ok, false);
    assert.equal((await orderRow(order.id)).status, "failed");
    assert.equal(calls.length, 0);
  });

  test("승인 주소가 결제창 서버가 아니면 요청을 보내지 않는다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay(() => assert.fail("다른 서버로 보내면 안 된다"));
    const result = await completeFirstPayReturn(returned(order, { approvalUrl: "https://evil.example/approval" }));
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.code, "INVALID_APPROVAL_URL");
    assert.equal(calls.length, 0);
    assert.equal(await getBalance(order.userId!), 0);
  });

  test("카드사가 거절하면(replyCode≠0000) 실패로 두고 지급하지 않는다", async () => {
    const order = await pendingOrder();
    mockFirstPay(() => ({ code: "200", data: { replyCode: "8373", replyMessage: "한도초과" } }));
    const result = await completeFirstPayReturn(returned(order));
    assert.deepEqual(result, { ok: false, orderId: order.id, code: "8373", message: "한도초과" });
    assert.equal((await orderRow(order.id)).status, "failed");
    assert.equal(await getBalance(order.userId!), 0);
  });

  test("승인 응답을 못 받으면 망취소한다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay((call) =>
      call.url.endsWith("/cancel") ? { code: "200", data: { replyCode: "0000" } } : new Error("timeout"),
    );
    const result = await completeFirstPayReturn(returned(order));
    assert.equal(!result.ok && result.code, "APPROVAL_UNKNOWN");
    const cancel = calls.find((c) => c.url === `${DEV}/cancel`);
    assert.ok(cancel, "망취소를 보내야 한다");
    assert.equal(cancel.body.netCancelFlag, "Y");
    assert.equal(cancel.body.mxIssueDate, firstPayIssueDate(order.createdAt));
    assert.equal(cancel.body.callHash, sha256(`testcorp${order.id}5000pass-key`));
    assert.equal((await orderRow(order.id)).status, "failed");
  });

  test("승인 금액이 주문과 다르면 망취소하고 지급하지 않는다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay((call) => (call.url.endsWith("/cancel") ? { code: "200", data: { replyCode: "0000" } } : approved(order, { amount: 100 })));
    const result = await completeFirstPayReturn(returned(order));
    assert.equal(!result.ok && result.code, "AMOUNT_MISMATCH");
    assert.equal(calls.filter((c) => c.url.endsWith("/cancel")).length, 1);
    assert.equal(await getBalance(order.userId!), 0);
  });

  test("승인 뒤 지급에 실패하면 망취소하고 실패 사유를 남긴다", async () => {
    // 상품 정의에 없는 주문이라 지급 단계에서 실패한다.
    const order = await pendingOrder({ productId: "drip-unknown" });
    const calls = mockFirstPay((call) => (call.url.endsWith("/cancel") ? { code: "200", data: { replyCode: "P501" } } : approved(order)));
    const result = await completeFirstPayReturn(returned(order));
    assert.equal(!result.ok && result.code, "FULFILL_FAILED");
    assert.equal(calls.find((c) => c.url.endsWith("/cancel"))?.body.tid, "TID123");
    const row = await orderRow(order.id);
    assert.equal(row.status, "failed");
    assert.match(row.failReason ?? "", /망취소 실패\(P501\)/);
  });

  test("통신은 됐는데 거래 결과가 없으면 승인 여부를 모르니 망취소한다", async () => {
    for (const reply of [{ code: "200", data: null }, { code: "200", data: { replyMessage: "처리 중" } }]) {
      const order = await pendingOrder();
      const calls = mockFirstPay((call) => (call.url.endsWith("/cancel") ? { code: "200", data: { replyCode: "0000" } } : reply));
      const result = await completeFirstPayReturn(returned(order));
      assert.equal(!result.ok && result.code, "APPROVAL_UNKNOWN");
      assert.equal(calls.find((c) => c.url.endsWith("/cancel"))?.body.netCancelFlag, "Y");
      assert.equal((await orderRow(order.id)).status, "failed");
    }
  });

  test("결제창 서버가 요청을 거절한 응답(4xx)은 승인되지 않은 것이라 망취소하지 않는다", async () => {
    const order = await pendingOrder();
    const calls = mockFirstPay(() => ({ code: "400", message: "잘못된요청입니다.", data: null }));
    const result = await completeFirstPayReturn(returned(order));
    assert.deepEqual(result, { ok: false, orderId: order.id, code: "400", message: "잘못된요청입니다." });
    assert.equal(calls.length, 1);
    assert.equal((await orderRow(order.id)).status, "failed");
  });

  test("다른 요청이 승인 중이면 기다리게 하고, 멈춘 지 오래면 망취소로 정리한다", async () => {
    const busy = await pendingOrder({ claimedMinutesAgo: 0 });
    let calls = mockFirstPay(() => assert.fail("진행 중인 주문에 요청하면 안 된다"));
    const waiting = await completeFirstPayReturn(returned(busy));
    assert.equal(!waiting.ok && waiting.code, "PROCESSING");
    assert.equal((await orderRow(busy.id)).status, "pending");
    assert.equal(calls.length, 0);

    const stuck = await pendingOrder({ claimedMinutesAgo: 10 });
    calls = mockFirstPay(() => ({ code: "200", data: { replyCode: "0000" } }));
    const recovered = await completeFirstPayReturn(returned(stuck));
    assert.equal(!recovered.ok && recovered.code, "APPROVAL_INTERRUPTED");
    assert.deepEqual(calls.map((c) => [c.url, c.body.netCancelFlag]), [[`${DEV}/cancel`, "Y"]]);
    const row = await orderRow(stuck.id);
    assert.equal(row.status, "failed");
    assert.match(row.failReason ?? "", /승인 처리 중단/);
  });

  test("매일 정기 작업은 멈춘 주문만 망취소로 정리한다", async () => {
    const stuck = [await pendingOrder({ claimedMinutesAgo: 30 }), await pendingOrder({ claimedMinutesAgo: 60 * 24 })];
    const fresh = await pendingOrder({ claimedMinutesAgo: 1 });
    const unclaimed = await pendingOrder();
    const calls = mockFirstPay(() => ({ code: "200", data: { replyCode: "0000" } }));
    assert.equal(await recoverStaleFirstPayOrders(), 2);
    assert.deepEqual(calls.map((c) => c.body.mxIssueNo).sort(), stuck.map((o) => o.id).sort());
    for (const o of stuck) assert.equal((await orderRow(o.id)).status, "failed");
    assert.equal((await orderRow(fresh.id)).status, "pending");
    assert.equal((await orderRow(unclaimed.id)).status, "pending");
  });

  test("없는 주문번호는 처리하지 않는다", async () => {
    const calls = mockFirstPay(() => assert.fail("승인을 요청하면 안 된다"));
    const result = await completeFirstPayReturn(returned({ id: "ord_missing", amount: 1000 }));
    assert.deepEqual(result, { ok: false, orderId: null, code: "ORDER_NOT_FOUND", message: "주문을 찾을 수 없어요" });
    assert.equal(calls.length, 0);
  });
});

describe("간편결제 다이렉트", () => {
  const input = { orderId: "ord_easy00001", createdAt: new Date("2026-12-22T03:00:00Z"), orderName: "크라운", amount: 1000, returnUrl: "https://example.invalid/r" };
  const live = async (run: () => Promise<void>) => {
    process.env.FIRSTPAY_ENV = "product";
    try { await run(); } finally { delete process.env.FIRSTPAY_ENV; }
  };

  test("운영계에서만 간편결제 화면을 바로 열고, 카드 결제창에는 간편결제를 붙이지 않는다", async () => {
    const calls = mockFirstPay(() => new Error("호출 금지"));
    await assert.rejects(requestFirstPayWindow({ ...input, easy: "naverpay" }), /테스트 환경/);
    assert.equal(calls.length, 0);
    await live(async () => {
      const sent = mockFirstPay((call) => ({ code: "0000", data: { forwardUrl: new URL("/pc", call.url).href, forwardMUrl: new URL("/m", call.url).href } }));
      await requestFirstPayWindow({ ...input, easy: "naverpay" });
      await requestFirstPayWindow(input);
      assert.deepEqual([sent[0].body.payMethod, sent[0].body.directView, sent[0].body.cardSelect], ["SP", true, "X7"]);
      assert.deepEqual([sent[1].body.payMethod, sent[1].body.directView, sent[1].body.cardSelect, sent[1].body.simplepayView], ["CC", undefined, undefined, false]);
    });
  });

  test("추가 간편결제도 계약과 사용 가능 여부를 구별하고 해당 코드로 직접 호출한다", async () => {
    const methods = [["samsungpay", "X9"], ["samsungwallet", "Y1"], ["lpay", "X5"], ["elevenpay", "W1"]] as const;
    const payMethods = methods.map(([, isuNo]) => ({ isuNo, payMethod: "SP", available: isuNo !== "Y1" }));
    mockFirstPay(() => ({ code: "0000", data: { mxId: "testcorp", payMethods } }));
    assert.deepEqual((await firstPayEasyMethods()).filter((m) => m.contracted),
      methods.map(([method, code]) => ({ method, contracted: true, available: code !== "Y1" })));
    await live(async () => {
      const calls = mockFirstPay(({ url }) => ({ code: "0000", data: { forwardUrl: new URL("/pc", url).href, forwardMUrl: new URL("/m", url).href } }));
      for (const [easy] of methods) await requestFirstPayWindow({ ...input, easy });
      assert.deepEqual(calls.map(({ body }) => [body.payMethod, body.directView, body.cardSelect]), methods.map(([, code]) => ["SP", true, code]));
    });
  });

  test("간편결제 주문은 간편결제로 취소하고, 원거래가 없을 때만 카드로 한 번 더 찾는다", async () => {
    const cancel = (method: string) => cancelFirstPay({ ...input, reason: "고객 요청", tid: "t1", method });
    let calls = mockFirstPay(() => ({ code: "0000", data: { replyCode: "0000" } }));
    await cancel("카카오페이 (국민카드)");
    await cancel("신용카드 (국민카드)");
    assert.deepEqual(calls.map((c) => c.body.payMethod), ["SP", "CC"]);
    calls = mockFirstPay((call) => ({ code: "0000", data: { replyCode: call.body.payMethod === "SP" ? "P502" : "0000" } }));
    await cancel("네이버페이");
    assert.deepEqual(calls.map((c) => c.body.payMethod), ["SP", "CC"]);
    calls = mockFirstPay(() => ({ code: "0000", data: { replyCode: "P568" } }));
    await cancel("네이버페이");
    assert.equal(calls.length, 1);
  });

  test("계약한 간편결제와 사용 가능 여부를 조회하고 다른 가맹점 응답은 믿지 않는다", async () => {
    const calls = mockFirstPay(() => ({ code: "0000", data: { mxId: "testcorp", payMethods: [
      { isuNo: "04", name: "현대", payMethod: "CC", available: true },
      { isuNo: "X4", name: "KAKAOPAY", payMethod: "SP", available: true },
      { isuNo: "X7", name: "NAVERPAY", payMethod: "SP", available: false },
    ] } }));
    const list = await firstPayEasyMethods();
    assert.deepEqual(calls[0].body, { mxId: "testcorp", callHash: sha256("testcorppass-key") });
    assert.deepEqual(list.filter((m) => m.contracted), [{ method: "kakaopay", contracted: true, available: true }, { method: "naverpay", contracted: true, available: false }]);
    mockFirstPay(() => ({ code: "0000", data: { mxId: "other", payMethods: [] } }));
    await assert.rejects(firstPayEasyMethods());
  });

  test("승인 응답의 간편결제 구분으로 실제 수단 이름을 남긴다", async () => {
    for (const [appFlag, issName, expected] of [
      ["K", "국민카드", "카카오페이 (국민카드)"], ["r", "", "네이버페이 (머니)"], ["N", "국민카드", "신용카드 (국민카드)"],
      ["S", "신한", "삼성페이 (신한)"], ["J", "", "삼성월렛 (머니)"], ["L", "롯데", "L페이 (롯데)"], ["C", "", "11페이"],
    ]) {
      const order = await pendingOrder();
      mockFirstPay(() => approved(order, { payMethod: "SP", appFlag, issName }));
      assert.equal((await completeFirstPayReturn(returned(order))).ok, true);
      assert.equal((await orderRow(order.id)).method, expected);
    }
  });

  test("구분 값이 없거나 모르는 값이면 고른 간편결제 이름을 남겨 환불도 간편결제로 보낸다", async () => {
    for (const [method, appFlag, issName, expected] of [
      ["카카오페이", undefined, "국민카드", "카카오페이 (국민카드)"], ["토스페이", "N", "", "토스페이"], ["네이버페이", "?", "", "네이버페이"],
      // 결제사가 다른 수단으로 알려 주면 그 값을 따른다.
      ["카카오페이", "T", "신한", "토스페이 (신한)"],
      ["신용·체크카드", undefined, "국민카드", "신용카드 (국민카드)"],
    ] as const) {
      const order = await pendingOrder({ method });
      mockFirstPay(() => approved(order, { payMethod: "SP", appFlag, issName }));
      assert.equal((await completeFirstPayReturn(returned(order))).ok, true);
      const saved = await orderRow(order.id);
      assert.equal(saved.method, expected);
      const calls = mockFirstPay(() => ({ code: "0000", data: { replyCode: "0000" } }));
      await cancelFirstPay({ ...input, reason: "고객 요청", tid: "t1", method: saved.method });
      assert.deepEqual(calls.map(({ body }) => body.payMethod), [expected.startsWith("신용카드") ? "CC" : "SP"]);
    }
  });
});
