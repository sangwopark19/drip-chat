import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { autoRecharges, orders, pointLots, referrals, user, type Order } from "@/db/schema";
import { paidAmountSince } from "./club";
import { activePasses } from "./passes";
import { countsAsRealPayment, createOrder, maybeAutoRecharge, paymentProviderFor, realPaymentsOpen } from "./payments";
import { getBalance, getWallet, InsufficientPointsError, spendPoints } from "./points";
import { abandonTossOrder, confirmTossPayment, recoverTossOrders } from "./toss-approval";
import { isTossReviewer, tossSecret, type Buyer } from "./toss-review";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
const originalFetch = globalThis.fetch;
const regular = { id: "kpn", email: "kpn@example.invalid", role: "user" };
let review: Buyer;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ ...regular, name: "일반" });
});
beforeEach(async () => {
  const id = randomUUID();
  review = { id, email: id + "@example.invalid", role: "user" };
  await db.insert(user).values({ ...review, name: "심사", emailVerified: true });
  delete process.env.VERCEL;
  delete process.env.TOSS_SECRET_KEY;
  Object.assign(process.env, {
    NODE_ENV: "test", FIRSTPAY_ENV: "product", FIRSTPAY_MX_ID: "fixture", FIRSTPAY_PASS_KEY: "fixture",
    TOSS_TEST_CLIENT_KEY: "test_ck_fixture", TOSS_TEST_SECRET_KEY: "test_sk_fixture",
    TOSS_LOCAL_REVIEW_HASH: createHash("sha256").update(id + ":" + review.email).digest("hex"),
  });
  globalThis.fetch = async () => { throw new Error("외부 통신 금지"); };
});
afterEach(() => { globalThis.fetch = originalFetch; });
after(() => closeDb());

const read = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];
const charge = (price = 1000) => createOrder(review, "charge", "drip-" + price, "toss");
const auth = (o: Order) => ({ orderId: o.id, paymentKey: "pk_" + o.id, amount: o.amount });
const done = (o: Order) => ({ ...auth(o), totalAmount: o.amount, balanceAmount: o.amount, status: "DONE", currency: "KRW", method: "카드" });

function gateway(order: Order, response: (method: string) => Response | Promise<Response>) {
  const calls: string[] = [];
  globalThis.fetch = async (url, options) => {
    const method = options?.method ?? "GET";
    calls.push(method);
    const base = "https://api.tosspayments.com/v1/payments";
    assert.equal(url, method === "POST" ? base + "/confirm" : base + "/orders/" + order.id);
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("authorization"), "Basic " + Buffer.from("test_sk_fixture:").toString("base64"));
    if (method === "POST") {
      assert.equal(headers.get("idempotency-key"), order.id);
      assert.deepEqual(JSON.parse(String(options?.body)), auth(order));
    }
    return response(method);
  };
  return calls;
}

test("토스는 고정 계정만 선택하고 일반·관리자·재가입·별칭은 KPN을 유지한다", async () => {
  assert.equal(paymentProviderFor(review), "toss");
  assert.equal(paymentProviderFor({ ...review, email: review.email.toUpperCase() }), "toss");
  for (const other of [regular, { ...regular, role: "admin" }, { ...review, id: "rejoined" }, { ...review, email: "alias@example.invalid" }]) {
    assert.equal(paymentProviderFor(other), "firstpay");
    await assert.rejects(createOrder(other, "charge", "drip-1000", "toss"));
  }
  await assert.rejects(createOrder(review, "charge", "drip-1000", "firstpay"));
  await assert.rejects(createOrder(review, "charge", "drip-1000", "mock"));
  await assert.rejects(createOrder(review, "charge", "drip-1000", "toss", true));
  assert.equal((await createOrder(regular, "charge", "drip-50000", "firstpay")).provider, "firstpay");
  assert.equal(realPaymentsOpen(), true);
  assert.equal(countsAsRealPayment("toss_test"), false);
  delete process.env.FIRSTPAY_PASS_KEY;
  assert.notEqual(paymentProviderFor(regular), "toss");
  process.env.VERCEL = "1";
  assert.equal(isTossReviewer(review), false);
});

test("실키·위젯 키·키 누락 시 심사 계정도 결제 불가, 이전 주문의 실키와 테스트 키를 혼용하지 않는다", () => {
  process.env.TOSS_SECRET_KEY = "live_sk_legacy";
  assert.equal(tossSecret("toss"), "live_sk_legacy");
  assert.equal(tossSecret("toss_test"), "test_sk_fixture");
  for (const [client, secret] of [["live_ck_x","live_sk_x"],["test_ck_x","live_sk_x"],["test_gck_x","test_gsk_y"],["test_ck_x",""],["","test_sk_x"]]) {
    process.env.TOSS_TEST_CLIENT_KEY = client;
    process.env.TOSS_TEST_SECRET_KEY = secret;
    assert.equal(paymentProviderFor(review), "none");
    assert.equal(paymentProviderFor(regular), "firstpay");
    assert.equal(tossSecret("toss_test"), secret.startsWith("test_sk_") ? secret : undefined);
  }
});

test("주문 소유자·금액·결제사 불일치와 KPN 주문의 토스 취소를 거절한다", async () => {
  const order = await charge();
  const kpn = await createOrder(regular, "charge", "drip-1000", "firstpay");
  const calls = gateway(order, () => Response.json(done(order)));
  await assert.rejects(confirmTossPayment(regular, auth(order)));
  await assert.rejects(confirmTossPayment(review, { ...auth(order), amount: 1 }));
  await assert.rejects(confirmTossPayment(review, auth(kpn)));
  await abandonTossOrder(regular, kpn.id, "취소");
  await abandonTossOrder(review, kpn.id, "취소");
  assert.equal((await read(kpn.id)).status, "pending");
  await abandonTossOrder(review, order.id, "USER_CANCEL");
  await confirmTossPayment(review, auth(order));
  assert.equal((await read(order.id)).status, "failed");
  assert.deepEqual(calls, []);
});

test("동시 승인·재방문은 한 번 지급하고 실결제·추천·후원·클럽 실적에는 포함하지 않는다", async () => {
  await db.insert(referrals).values({ refereeId: review.id, referrerId: regular.id });
  const order = await charge(5000);
  assert.equal(order.provider, "toss_test");
  const calls = gateway(order, () => Response.json(done(order)));
  await Promise.all([confirmTossPayment(review, auth(order)), confirmTossPayment(review, auth(order))]);
  await confirmTossPayment(review, auth(order));
  assert.equal(calls.filter((m) => m === "POST").length, 1);
  assert.equal((await read(order.id)).status, "paid");
  const wallet = await getWallet(review.id);
  assert.deepEqual([wallet.paid, wallet.dev, await getBalance(review.id)], [0, 5000, 5250]);
  assert.equal(await paidAmountSince(review.id, new Date(0)), 0);
  assert.equal(await getBalance(regular.id), 0);
  await assert.rejects(spendPoints(review.id, 100, "donation", "후원", { cashOnly: true }), InsufficientPointsError);
  assert.equal((await db.select().from(pointLots).where(eq(pointLots.orderId, order.id))).length, 2);
});

test("5만 원 단건·여러 결제창의 합산 초과·심사 계정 자동 충전을 차단한다", async () => {
  await assert.rejects(charge(50000), /5만 원/);
  const a = await charge(30000);
  const b = await charge(30000);
  const calls = gateway(a, () => Response.json(done(a)));
  await confirmTossPayment(review, auth(a));
  await assert.rejects(confirmTossPayment(review, auth(b)), /5만 원/);
  await assert.rejects(charge(30000), /5만 원/);
  assert.deepEqual(calls, ["POST"]);
  await db.insert(autoRecharges).values({ userId: review.id, enabled: true, threshold: 500, productId: "drip-1000" });
  await maybeAutoRecharge({ ...review, name: "심사" }, 0);
  assert.equal((await db.select().from(orders).where(eq(orders.userId, review.id))).length, 2);
});

test("승인 500 뒤 동일 주문 조회 DONE으로 이용권을 한 번 지급한다", async () => {
  const order = await createOrder(review, "pass", "memory-plus-30", "toss");
  const calls = gateway(order, (m) => m === "POST" ? new Response("오류", { status: 500 }) : Response.json(done(order)));
  await confirmTossPayment(review, auth(order));
  await confirmTossPayment(review, auth(order));
  assert.deepEqual(calls, ["POST", "GET"]);
  assert.equal((await activePasses(review.id)).length, 1);
});

test("응답 유실·불일치는 대기로 보존하고 늦은 취소를 무시하며 정기 조회가 복구한다", async () => {
  const order = await charge(30000);
  const calls = gateway(order, (m) => {
    if (m === "POST") throw new DOMException("timeout", "TimeoutError");
    return Response.json({ ...done(order), paymentKey: "other" });
  });
  await assert.rejects(confirmTossPayment(review, auth(order)), /승인 결과/);
  await abandonTossOrder(review, order.id, "늦은 실패");
  await assert.rejects(charge(30000), /5만 원/);
  assert.deepEqual(calls, ["POST", "GET"]);
  assert.equal((await read(order.id)).status, "pending");
  assert.equal((await read(order.id)).paymentKey, auth(order).paymentKey);
  assert.equal(await getBalance(review.id), 0);
  await db.update(orders).set({ updatedAt: new Date(0) }).where(eq(orders.id, order.id));
  const recovery = gateway(order, () => Response.json(done(order)));
  assert.equal(await recoverTossOrders(), 1);
  assert.equal(await recoverTossOrders(), 0);
  assert.deepEqual(recovery, ["GET"]);
  assert.equal(await getBalance(review.id), 32400);
});

test("응답의 주문·통화·금액·잔액 불일치로 지급하지 않고 최종 만료가 확인될 때만 실패 처리한다", async () => {
  const order = await charge();
  for (const patch of [{orderId:"other"}, {currency:"USD"}, {totalAmount:1}, {balanceAmount:0}, {status:"IN_PROGRESS"}]) {
    gateway(order, () => Response.json({ ...done(order), ...patch }));
    await assert.rejects(confirmTossPayment(review, auth(order)), /승인 결과/);
    assert.equal(await getBalance(review.id), 0);
  }
  const calls = gateway(order, () => Response.json({ ...done(order), status:"EXPIRED" }));
  await confirmTossPayment(review, auth(order));
  assert.deepEqual(calls, ["GET"]);
  assert.equal((await read(order.id)).status, "failed");
});

test("토스 명시적 거절은 지급 없이 닫고 승인 중복 응답은 원주문을 조회한다", async () => {
  const declined = await charge();
  const rejected = gateway(declined, () => Response.json({ code: "REJECT_CARD_COMPANY" }, { status: 400 }));
  await confirmTossPayment(review, auth(declined));
  assert.equal((await read(declined.id)).status, "failed");
  assert.deepEqual(rejected, ["POST"]);
  const order = await charge();
  const calls = gateway(order, (m) => m === "POST" ? Response.json({ code: "ALREADY_PROCESSED_PAYMENT" }, { status: 400 }) : Response.json(done(order)));
  await confirmTossPayment(review, auth(order));
  assert.deepEqual(calls, ["POST", "GET"]);
  assert.equal(await getBalance(review.id), 1000);
});

test("승인 직후 지급 트랜잭션이 중단되면 재방문에서 조회로만 복구한다", async () => {
  const order = await charge();
  await db.update(orders).set({ productId: "missing" }).where(eq(orders.id, order.id));
  const calls = gateway(order, () => Response.json(done(order)));
  await assert.rejects(confirmTossPayment(review, auth(order)), /상품 정보/);
  assert.equal((await read(order.id)).status, "pending");
  assert.equal(await getBalance(review.id), 0);
  await db.update(orders).set({ productId: order.productId }).where(eq(orders.id, order.id));
  await confirmTossPayment(review, auth(order));
  assert.deepEqual(calls, ["POST", "GET"]);
  assert.equal(await getBalance(review.id), 1000);
});
