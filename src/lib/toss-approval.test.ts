import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { autoRecharges, orders, pointLots, referrals, user, type Order } from "@/db/schema";
import { paidAmountSince } from "./club";
import { activePasses } from "./passes";
import { GET as failRoute } from "@/app/api/payments/toss/fail/[orderId]/route";
import { GET as returnRoute } from "@/app/api/payments/toss/return/route";
import { payRouteKey, type PayMethod } from "./pay-methods";
import { hasTossRoute, payMenu, selectPayment, tossStageReady } from "./pay-routing";
import { countsAsRealPayment, createOrder, maybeAutoRecharge, paymentProviderFor, PaymentError, realPaymentsOpen, tossChargeLeft } from "./payments";
import { getBalance, getWallet, InsufficientPointsError, spendPoints } from "./points";
import { payMethodStats } from "./queries/pay-stats";
import { setSetting } from "./settings";
import { abandonTossOrder, confirmTossPayment, confirmTossReturn, recoverTossOrders } from "./toss-approval";
import { tossCheckout } from "./toss-checkout";
import { isTossReviewer, tossLiveConfig, tossLiveState, tossSecret, type Buyer } from "./toss-review";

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
  review = { id, email: id + "@example.invalid", role: "user", adultVerifiedAt: new Date() };
  await db.insert(user).values({ ...review, name: "심사", emailVerified: true });
  delete process.env.VERCEL;
  delete process.env.TOSS_CLIENT_KEY;
  delete process.env.TOSS_SECRET_KEY;
  await setSetting("payRoutes", "");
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

function gateway(order: Order, response: (method: string) => Response | Promise<Response>, secret = "test_sk_fixture") {
  const calls: string[] = [];
  globalThis.fetch = async (url, options) => {
    const method = options?.method ?? "GET";
    calls.push(method);
    const base = "https://api.tosspayments.com/v1/payments";
    assert.equal(url, method === "POST" ? base + "/confirm" : base + "/orders/" + order.id);
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("authorization"), "Basic " + Buffer.from(secret + ":").toString("base64"));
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
  await assert.rejects(createOrder(review, "charge", "drip-1000", "toss", { auto: true }));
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

// ── 일반 회원 실결제 ──────────────────────────────────────────────────

/** 라이브 키를 넣고 결제수단을 연 새 회원 */
async function liveBuyer(routes: string, role = "user"): Promise<Buyer> {
  process.env.TOSS_CLIENT_KEY = "live_ck_fixture";
  process.env.TOSS_SECRET_KEY = "live_sk_fixture";
  await setSetting("payRoutes", routes);
  const id = randomUUID();
  const buyer = { id, email: id + "@example.invalid", role, adultVerifiedAt: new Date() };
  await db.insert(user).values({ ...buyer, name: "회원", emailVerified: true });
  return buyer;
}
const live = (buyer: Buyer, price = 1000, method: PayMethod = "kakaopay") =>
  createOrder(buyer, "charge", "drip-" + price, "firstpay", { pay: { gateway: "toss", method } });
const easyDone = (o: Order) => ({ ...done(o), method: "간편결제", easyPay: { provider: "카카오페이", amount: o.amount, discountAmount: 0 } });
const names = async (buyer: Buyer | null) => (await payMenu(buyer)).routes.map(payRouteKey);

test("토스 카드가 열려도 한도를 넘으면 KPN으로 안내하고, 확인한 결제사가 바뀌면 주문 전에 멈춘다", async () => {
  const buyer = await liveBuyer("toss.card:all");
  assert.deepEqual(await selectPayment(buyer, "card", "charge", 10_000, "toss"), { gateway: "toss", method: "card" });
  assert.deepEqual(await selectPayment(buyer, "card", "charge", 50_000, "firstpay"), { gateway: "firstpay", method: "card" });
  await assert.rejects(selectPayment(buyer, "card", "charge", 50_000, "toss"), /결제사가 바뀌었어요/);
  await setSetting("payRoutes", "");
  await assert.rejects(selectPayment(buyer, "card", "charge", 10_000, "toss"), /결제사가 바뀌었어요/);
});

test("키가 있어도 설정에서 열기 전에는 퍼스트페이 카드만 남고, 단계별로 관리자와 회원에게 열린다", async () => {
  const buyer = await liveBuyer("");
  const admin = { ...buyer, role: "admin" };
  assert.deepEqual(await names(buyer), ["firstpay.card"]);
  assert.deepEqual(await names(null), []);
  await setSetting("payRoutes", "toss.kakaopay:all,toss.tosspay:admin");
  assert.deepEqual(await names(buyer), ["toss.kakaopay", "firstpay.card"]);
  assert.deepEqual(await names(admin), ["toss.kakaopay", "toss.tosspay", "firstpay.card"]);
  await assert.rejects(selectPayment(buyer, "tosspay", "charge", 1000), PaymentError);
  assert.deepEqual(await selectPayment(buyer, "kakaopay", "charge", 1000), { gateway: "toss", method: "kakaopay" });
  assert.deepEqual(await selectPayment(buyer, "card", "charge", 50_000), { gateway: "firstpay", method: "card" });
  await assert.rejects(selectPayment(buyer, "kakaopay", "charge", 50_000), /5만 원 미만/);

  // 키가 빠지거나 섞이면 설정이 열려 있어도 닫힌다.
  for (const [client, secret] of [["", "live_sk_x"], ["live_ck_x", ""], ["test_ck_x", "live_sk_x"], ["live_ck_x", "test_sk_x"], ["live_gck_x", "live_gsk_x"]]) {
    Object.assign(process.env, { TOSS_CLIENT_KEY: client, TOSS_SECRET_KEY: secret });
    assert.equal(tossLiveConfig(), null);
    // 관리자 화면은 빠진 것과 종류가 다른 것을 나눠 알려 준다.
    assert.equal(tossLiveState(), client && secret ? "invalid" : "missing");
    assert.deepEqual(await names(buyer), ["firstpay.card"]);
    await assert.rejects(live(buyer), PaymentError);
  }
  // 기본 결제사가 실결제가 아니면(개발계) 토스 실결제도 열지 않는다.
  Object.assign(process.env, { TOSS_CLIENT_KEY: "live_ck_fixture", TOSS_SECRET_KEY: "live_sk_fixture", FIRSTPAY_ENV: "develop" });
  assert.ok(!(await names(admin)).includes("toss.kakaopay"));
  await assert.rejects(live(buyer), PaymentError);
});

test("토스 결제는 심사 계정과 일반 회원 모두 성인 인증을 마쳐야 주문할 수 있고, KPN 결제는 그대로다", async () => {
  const count = async (id: string) => (await db.select().from(orders).where(eq(orders.userId, id))).length;
  const expired = new Date();
  expired.setUTCMonth(expired.getUTCMonth() - 13);
  for (const adultVerifiedAt of [undefined, null, expired]) {
    const reviewer = { ...review, adultVerifiedAt };
    assert.equal((await payMenu(reviewer)).adultUntil, null);
    assert.equal(await hasTossRoute(reviewer), true, "성인 콘텐츠를 숨겨도 인증을 시작할 수 있어야 한다");
    await assert.rejects(createOrder(reviewer, "charge", "drip-1000", "toss"), /성인 인증/);
    await assert.rejects(createOrder(reviewer, "pass", "memory-plus-30", "toss"), /성인 인증/);
    await assert.rejects(selectPayment(reviewer, "card", "charge", 1000), /성인 인증/);
  }
  assert.equal(await count(review.id), 0, "주문을 만들기 전에 멈춘다");
  assert.ok((await payMenu(review)).adultUntil! > new Date().toISOString());
  assert.equal((await charge()).provider, "toss_test");

  const member = { ...(await liveBuyer("toss.kakaopay:all,toss.card:all")), adultVerifiedAt: null };
  await assert.rejects(live(member), /성인 인증/);
  await assert.rejects(selectPayment(member, "kakaopay", "charge", 1000), /성인 인증/);
  assert.equal(await count(member.id), 0);
  // 토스 카드가 열려 있어도 인증하지 않은 회원의 카드는 KPN으로 받는다.
  assert.deepEqual(await selectPayment(member, "card", "charge", 1000), { gateway: "firstpay", method: "card" });
  assert.equal((await createOrder(member, "charge", "drip-1000", "firstpay")).provider, "firstpay");
  const verified = { ...member, adultVerifiedAt: new Date() };
  assert.deepEqual(await selectPayment(verified, "card", "charge", 1000), { gateway: "toss", method: "card" });
  assert.equal((await live(verified)).provider, "toss");

  await setSetting("payRoutes", "");
  assert.equal(await hasTossRoute(member), false);
});

test("심사 계정은 설정이 비어 있으면 지금 경로 그대로이고, 열린 수단도 테스트 키로만 결제한다", async () => {
  await liveBuyer("");
  assert.deepEqual(await names(review), ["toss.card"]);
  assert.equal((await payMenu(review)).test, true);
  await setSetting("payRoutes", "toss.kakaopay:admin,firstpay.naverpay:all");
  assert.deepEqual(await names(review), ["toss.kakaopay", "toss.card"]);
  const order = await createOrder(review, "charge", "drip-1000", "toss", { pay: { gateway: "toss", method: "kakaopay" } });
  assert.equal(order.provider, "toss_test");
  assert.equal(tossCheckout(order, review.id)?.clientKey, "test_ck_fixture");
  assert.equal(tossCheckout(order, review.id)?.easyPay, "KAKAOPAY");
});

test("라이브 키 전에는 관리자만 단계까지 열 수 있고 심사 계정에만 테스트 결제로 보인다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:admin");
  delete process.env.TOSS_CLIENT_KEY;
  delete process.env.TOSS_SECRET_KEY;
  assert.deepEqual([tossStageReady("admin"), tossStageReady("all")], [true, false]);
  assert.deepEqual(await names({ ...buyer, role: "admin" }), ["firstpay.card"]);
  assert.deepEqual(await names(review), ["toss.kakaopay", "toss.card"]);
  delete process.env.TOSS_TEST_CLIENT_KEY;
  assert.equal(tossStageReady("admin"), false);
  Object.assign(process.env, { TOSS_CLIENT_KEY: "live_ck_fixture", TOSS_SECRET_KEY: "live_sk_fixture" });
  assert.equal(tossStageReady("all"), true);
});

test("일반 회원의 토스 결제는 로그인 없이 돌아와도 한 번 지급하고 실매출·추천·클럽에 잡힌다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:all");
  const order = await live(buyer, 10_000);
  assert.equal(order.provider, "toss");
  assert.equal(order.method, "카카오페이");
  assert.equal(countsAsRealPayment(order.provider), true);
  assert.equal(tossCheckout(order, buyer.id)?.clientKey, "live_ck_fixture");
  assert.equal(tossCheckout({ ...order, method: "삼성월렛 머니" }, buyer.id), null);
  const calls = gateway(order, () => Response.json(easyDone(order)), "live_sk_fixture");
  await Promise.all([confirmTossReturn(auth(order)), confirmTossReturn(auth(order))]);
  await confirmTossPayment(buyer, auth(order));
  assert.equal(calls.filter((m) => m === "POST").length, 1);
  const paid = await read(order.id);
  assert.equal(paid.status, "paid");
  assert.equal(paid.method, "카카오페이");
  const lots = await db.select().from(pointLots).where(eq(pointLots.userId, buyer.id));
  assert.equal(lots.filter((l) => l.kind === "paid").reduce((n, l) => n + l.amount, 0), 10_000);
  assert.equal(await paidAmountSince(buyer.id, new Date(Date.now() - 60_000)), 10_000);
});

test("승인 직전에 하루 한도를 다시 보고, 심사 계정 테스트 금액과 섞지 않는다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:all");
  const [first, second] = [await live(buyer, 30_000), await live(buyer, 30_000)];
  gateway(first, () => Response.json(easyDone(first)), "live_sk_fixture");
  await confirmTossReturn(auth(first));
  assert.equal(await tossChargeLeft(buyer.id, "toss"), 19_999);
  assert.equal(await tossChargeLeft(buyer.id, "toss_test"), 49_999);
  globalThis.fetch = async () => { throw new Error("한도를 넘으면 승인 요청을 보내지 않는다"); };
  await assert.rejects(confirmTossReturn(auth(second)), /5만 원 미만/);
  // 청구되지 않은 주문이라 이유를 적어 닫는다. 대기로 남으면 결과 화면이 왜 멈췄는지 알려 주지 못한다.
  const over = await read(second.id);
  assert.deepEqual([over.status, over.paymentKey], ["failed", null]);
  assert.match(over.failReason!, /5만 원 미만/);
  // 승인을 요청했는데 결과를 모르는 주문은 닫지 않는다.
  const unknown = await live(buyer, 1000);
  globalThis.fetch = async () => { throw new Error("응답 유실"); };
  await assert.rejects(confirmTossReturn(auth(unknown)), /확인하고 있어요/);
  assert.equal((await read(unknown.id)).status, "pending");
  assert.equal(await tossChargeLeft(buyer.id, "toss"), 18_999);
  await assert.rejects(live(buyer, 30_000), /5만 원 미만/);
  await assert.rejects(live(buyer, 50_000), /5만 원 미만/);
  assert.equal((await live(buyer, 10_000)).status, "pending");
});

test("간편결제사가 403으로 거절하면 이유를 남기고 닫아 다른 수단으로 바로 결제할 수 있다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:all");
  const order = await live(buyer);
  const calls = gateway(order, () => Response.json({ code: "REJECT_ACCOUNT_PAYMENT", message: "잔액부족" }, { status: 403 }), "live_sk_fixture");
  await confirmTossReturn(auth(order));
  assert.deepEqual(calls, ["POST"]);
  const closed = await read(order.id);
  assert.equal(closed.status, "failed");
  assert.match(closed.failReason!, /잔액이 부족/);
  assert.equal(await tossChargeLeft(buyer.id, "toss"), 49_999);
});

test("쓸 수 없는 카드로 승인이 거절되면 기다리게 하지 않고 다른 카드나 결제수단을 안내한다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:all");
  const listed = await live(buyer);
  const once = gateway(listed, () => Response.json({ code: "INVALID_CARD_COMPANY" }, { status: 400 }), "live_sk_fixture");
  await confirmTossReturn(auth(listed));
  assert.deepEqual(once, ["POST"]);
  assert.match((await read(listed.id)).failReason!, /^INVALID_CARD_COMPANY: .*다른 카드나 결제수단/);
  // 모르는 코드면 조회해서 승인 실패를 확인한 뒤 닫는다.
  const unlisted = await live(buyer);
  const calls = gateway(unlisted, (m) => m === "POST" ? Response.json({ code: "SOME_NEW_CODE" }, { status: 400 }) : Response.json({ ...easyDone(unlisted), status: "ABORTED" }), "live_sk_fixture");
  await confirmTossReturn(auth(unlisted));
  assert.deepEqual(calls, ["POST", "GET"]);
  const closed = await read(unlisted.id);
  assert.equal(closed.status, "failed");
  assert.match(closed.failReason!, /다른 카드나 결제수단/);
  assert.equal(await getBalance(buyer.id), 0);
});

test("결제수단을 닫은 뒤에도 이미 시작한 결제를 끝내고, 결제 기록이 없는 주문은 하루 뒤 정리한다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:all");
  const [paid, missing] = [await live(buyer), await live(buyer)];
  await setSetting("payRoutes", "");
  delete process.env.TOSS_CLIENT_KEY;
  const old = new Date(Date.now() - 10 * 60_000);
  await db.update(orders).set({ paymentKey: "pk_" + paid.id, updatedAt: old }).where(eq(orders.id, paid.id));
  await db.update(orders).set({ paymentKey: "pk_" + missing.id, updatedAt: old }).where(eq(orders.id, missing.id));
  globalThis.fetch = async (url, options) => {
    assert.equal(new Headers(options?.headers).get("authorization"), "Basic " + Buffer.from("live_sk_fixture:").toString("base64"));
    return String(url).endsWith(paid.id) ? Response.json(easyDone(paid)) : Response.json({ code: "NOT_FOUND_PAYMENT" }, { status: 404 });
  };
  await recoverTossOrders();
  assert.equal((await read(paid.id)).status, "paid");
  assert.equal((await read(missing.id)).status, "pending");
  await db.update(orders).set({ createdAt: new Date(Date.now() - 25 * 60 * 60_000), updatedAt: old }).where(eq(orders.id, missing.id));
  await recoverTossOrders();
  assert.equal((await read(missing.id)).status, "failed");
});

test("결제사 복귀 주소는 결제 키를 결과 화면으로 넘기지 않고, 결제창 닫기는 주문번호를 붙여 보낸다", async () => {
  const buyer = await liveBuyer("toss.kakaopay:all");
  const order = await live(buyer);
  gateway(order, () => Response.json(easyDone(order)), "live_sk_fixture");
  const back = await returnRoute(new Request(`https://example.invalid/api/payments/toss/return?${new URLSearchParams({ paymentType: "NORMAL", orderId: order.id, paymentKey: "pk_" + order.id, amount: "1000" })}`));
  assert.equal(back.status, 303);
  assert.equal(back.headers.get("location"), "https://example.invalid/store/payment/success?orderId=" + order.id);
  assert.equal((await read(order.id)).status, "paid");
  assert.equal((await returnRoute(new Request("https://example.invalid/api/payments/toss/return?orderId=../evil"))).headers.get("location"), "https://example.invalid/store");
  const fail = await failRoute(new Request("https://example.invalid/api/payments/toss/fail/" + order.id + "?code=PAY_PROCESS_CANCELED&message=x"), { params: Promise.resolve({ orderId: order.id }) });
  assert.equal(fail.headers.get("location"), `https://example.invalid/store/payment/fail?orderId=${order.id}&code=PAY_PROCESS_CANCELED&message=x`);
});

test("결제수단별 집계는 시작·승인·취소·실패를 나누고 테스트 결제와 자동 충전은 뺀다", async () => {
  await db.delete(orders);
  const buyer = await liveBuyer("toss.kakaopay:all");
  const [paid, canceled, declined] = [await live(buyer, 5000), await live(buyer), await live(buyer)];
  await live(buyer);
  await charge();
  gateway(paid, () => Response.json(easyDone(paid)), "live_sk_fixture");
  await confirmTossReturn(auth(paid));
  await abandonTossOrder(buyer, canceled.id, "PAY_PROCESS_CANCELED: 사용자가 결제를 취소했어요");
  gateway(declined, () => Response.json({ code: "REJECT_CARD_COMPANY" }, { status: 403 }), "live_sk_fixture");
  await confirmTossReturn(auth(declined));
  await createOrder(buyer, "charge", "drip-1000", "firstpay");
  const expected = [
    { gateway: "toss", method: "kakaopay", started: 4, paid: 1, canceled: 1, failed: 1, open: 1, amount: 5000 },
    { gateway: "firstpay", method: "card", started: 1, paid: 0, canceled: 0, failed: 0, open: 1, amount: 0 },
  ];
  assert.deepEqual(await payMethodStats(), expected);
  // 나중에 전액 환불해도(상태가 canceled로 바뀜) 승인 건수와 환불 전 금액은 그대로다.
  await db.update(orders).set({ status: "canceled", refundedAmount: 5000 }).where(eq(orders.id, paid.id));
  assert.deepEqual(await payMethodStats(), expected);
});
