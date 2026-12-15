import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import { and, asc, desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import {
  adminActions,
  notifications,
  orderRefunds,
  orders,
  pointLots,
  pointTransactions,
  referrals,
  starTransactions,
  user,
  userPasses,
  type Order,
} from "@/db/schema";
import { spendStars } from "@/lib/creator";
import { fulfillOrder } from "@/lib/payments";
import { getBalance, grantPoints, refundPoints, spendPoints } from "@/lib/points";
import { firstPayRefundedAmount, firstPayIssueDate } from "@/lib/firstpay";
import { activePasses, grantPass } from "@/lib/passes";
import { orderRefundDetails, reconcileOrderRefund, submitOrderRefund, type SubmitRefund } from "@/lib/order-refunds";
import { quoteRefund } from "@/lib/refund-policy";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.FIRSTPAY_ENV;
process.env.FIRSTPAY_MX_ID = "testcorp";
process.env.FIRSTPAY_PASS_KEY = "local-fixture";
const admin = "refund-test-admin";
const originalFetch = globalThis.fetch;
before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: admin, name: "관리자", email: "refund-admin@test.local", role: "admin" });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});
after(() => closeDb());

async function paid(options: { pass?: boolean; auto?: boolean; provider?: string; buyer?: string } = {}) {
  const uid = options.buyer ?? randomUUID();
  if (!options.buyer) await db.insert(user).values({ id: uid, name: "주문자", email: uid + "@test.local" });
  const [order] = await db
    .insert(orders)
    .values({
      id: "ord_" + randomUUID().slice(0, 24),
      userId: uid,
      kind: options.pass ? "pass" : "charge",
      productId: options.pass ? "memory-plus-30" : "drip-5000",
      orderName: options.pass ? "메모리+ 30일" : "크라운 5,000 (+250)",
      amount: options.pass ? 4900 : 5000,
      provider: options.provider ?? "firstpay_test",
      auto: options.auto ?? false,
    })
    .returning();
  await fulfillOrder(order.id, { paymentKey: "test-payment-key", method: "카드" });
  return { order, uid };
}

function firstPay(order: Order, behavior: "ok" | "decline" | "duplicate" | "timeout" = "ok") {
  const bank = { canceled: 0, calls: [] as { path: string; data: Record<string, string | number> }[] };
  globalThis.fetch = async (input, options) => {
    assert.equal(new URL(String(input)).origin, "https://dev.firstpay.co.kr");
    const path = new URL(String(input)).pathname;
    const data = JSON.parse(String(options?.body));
    assert.equal(data.mxIssueNo, order.id);
    bank.calls.push({ path, data });
    const common = { mxId: "testcorp", mxIssueNo: order.id, mxIssueDate: data.mxIssueDate };
    if (path.endsWith("inquiry-overview"))
      return Response.json({
        code: "200",
        data: {
          ...common,
          replyCode: "0000",
          totalAmount: order.amount,
          cancelAmount: bank.canceled,
          remainAmount: order.amount - bank.canceled,
          transaction: bank.canceled === 0 ? "APPROVED" : bank.canceled === order.amount ? "CANCELLED" : "PARTIAL_CANCELLED",
        },
      });
    assert.equal(path, order.auto ? (Number(data.amount) < order.amount ? "/api/v1/bill_cancel" : "/bill/cancel") : "/cancel");
    if (behavior === "duplicate") return Response.json({ code: "200", data: { replyCode: "P499", replyMessage: "잠시후 재시도" } });
    if (behavior === "timeout") throw new Error("connection lost");
    if (behavior === "decline") return Response.json({ code: "200", data: { replyCode: "P503", replyMessage: "부분취소불가" } });
    bank.canceled += Number(data.amount);
    return Response.json({ code: "200", data: { ...common, replyCode: "0000", amount: data.amount } });
  };
  return bank;
}

async function request(id: string, quantity?: number, mode: SubmitRefund["mode"] = "withdrawal"): Promise<SubmitRefund> {
  const details = (await orderRefundDetails(id))!;
  const expected = quoteRefund(details.terms, mode, quantity ?? details.terms.crownsLeft);
  if (typeof expected === "string") throw new Error(expected);
  return {
    id: randomUUID(),
    orderId: id,
    mode,
    expected,
    reason: "고객 요청",
    previousAmount: details.order.refundedAmount,
    unusedPassConfirmed: false,
    external: false,
  };
}

test("전액 취소는 해당 주문 묶음만 회수하고 같은 요청의 감사·알림·PG 취소를 한 번만 남긴다", async () => {
  const { order, uid } = await paid();
  await grantPoints(uid, 900, "admin", "다른 보너스");
  const bank = firstPay(order);
  const input = await request(order.id);
  assert.deepEqual(input.expected, { amount: 5000, fee: 0, crowns: 5000, bonus: 250 });
  const results = await Promise.all([submitOrderRefund(input, admin), submitOrderRefund(input, admin)]);
  assert.ok(results.some((r) => r.status === "completed"));
  assert.equal((await submitOrderRefund(input, admin)).status, "completed");
  await assert.rejects(submitOrderRefund({ ...input, expected: { ...input.expected, amount: 1 } }, admin), /다른 환불 내용/);
  assert.equal(bank.calls.filter((c) => c.path === "/cancel").length, 1);
  assert.equal(bank.calls.find((c) => c.path === "/cancel")?.data.netCancelFlag, undefined);
  assert.equal(await getBalance(uid), 900);
  assert.equal((await orderRefundDetails(order.id))!.order.status, "canceled");
  assert.equal(
    (
      await db
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, uid), eq(notifications.title, "결제 환불을 처리했어요")))
    ).length,
    1,
  );
});

test("자동충전과 일반 충전의 부분취소, 반복 환불, 오래된 미리보기, 거절 후 정확한 복구", async () => {
  for (const auto of [false, true]) {
    const { order, uid } = await paid({ auto });
    const bank = firstPay(order);
    const input = await request(order.id, 1000);
    await submitOrderRefund(input, admin);
    const call = bank.calls.find((c) => c.path.endsWith("/cancel") || c.path.endsWith("/bill_cancel"))!;
    assert.equal(call.path, auto ? "/api/v1/bill_cancel" : "/cancel");
    if (!auto) assert.match(String(call.data.subOrderNo), /^[a-f0-9]{12}$/);
    assert.equal(await getBalance(uid), 4000);
    await assert.rejects(submitOrderRefund({ ...input, id: randomUUID() }, admin), /바뀌었어요/);
    const other = firstPay(order, "decline");
    other.canceled = 1000;
    const failed = await submitOrderRefund(await request(order.id, 400), admin);
    assert.equal(failed.status, "failed");
    assert.equal(await getBalance(uid), 4000);
    const last = firstPay(order);
    last.canceled = 1000;
    await submitOrderRefund(await request(order.id), admin);
    assert.equal(last.canceled, 5000);
    assert.equal(await getBalance(uid), 0);
  }
});

test("사용 중 잔액 변경을 취소 전에 막고 이미 쓴 크라운은 일반 환불에서 제외한다", async () => {
  const { order, uid } = await paid();
  const bank = firstPay(order);
  const stale = await request(order.id);
  await spendPoints(uid, 1000, "image", "사용", { onlyKind: "dev" });
  await assert.rejects(submitOrderRefund(stale, admin), /남은 충전 크라운/);
  assert.equal(bank.canceled, 0);
  const revised = await request(order.id);
  assert.equal(revised.expected.amount, 4000);
  await submitOrderRefund(revised, admin);
  assert.equal((await orderRefundDetails(order.id))!.order.refundedAmount, 4000);
  assert.equal(await getBalance(uid), 0);
});

test("응답 유실 시 재전송 없이 대사하고 중복 확인에도 한 번만 회수한다", async () => {
  const { order, uid } = await paid();
  const bank = firstPay(order, "timeout");
  const input = await request(order.id, 700);
  assert.equal((await submitOrderRefund(input, admin)).status, "pending");
  assert.equal(await getBalance(uid), 4300);
  assert.equal((await reconcileOrderRefund(input.id, admin, "check")).status, "pending");
  await assert.rejects(reconcileOrderRefund(input.id, admin, "release"), /2분/);
  await assert.rejects(submitOrderRefund({ ...input, id: randomUUID() }, admin), /처리 중/);
  bank.canceled = 700;
  await Promise.all([reconcileOrderRefund(input.id, admin, "check"), reconcileOrderRefund(input.id, admin, "release")]);
  assert.equal((await orderRefundDetails(order.id))!.order.refundedAmount, 700);
  assert.equal(bank.calls.filter((c) => c.path === "/cancel").length, 1);
});

test("외부 취소를 금액 대조 후 반영하고 중복 취소하지 않는다", async () => {
  const { order } = await paid();
  const bank = firstPay(order);
  bank.canceled = 1000;
  const input = await request(order.id, 1000);
  await assert.rejects(submitOrderRefund(input, admin), /누적 취소액/);
  await submitOrderRefund({ ...input, external: true }, admin);
  assert.equal(bank.calls.filter((c) => c.path === "/cancel").length, 0);
  assert.equal((await orderRefundDetails(order.id))!.order.refundedAmount, 1000);
});

test("7일 경과 시 공제 금액을 명시하고 회사 귀책 전액 환불 뒤 늦은 생성 실패가 회수분을 복원하지 않는다", async () => {
  const { order, uid } = await paid();
  firstPay(order);
  await db
    .update(orders)
    .set({ paidAt: new Date(Date.now() - 8 * 86_400_000) })
    .where(eq(orders.id, order.id));
  const spent = await spendPoints(uid, 500, "image", "사용", { onlyKind: "dev" });
  const input = await request(order.id);
  assert.deepEqual(input.expected, { amount: 3500, fee: 1000, crowns: 4500, bonus: 250 });
  await assert.rejects(request(order.id, 1000), /공제/);
  await submitOrderRefund(await request(order.id, undefined, "service_error"), admin);
  await refundPoints(uid, spent, "이미지 실패");
  assert.equal(await getBalance(uid), 0);
});

test("결과 확인 중인 전액 환불 동안 실패한 생성분은 그 환불에 묶여 쓸 수 없고, 거절되면 함께 돌아오며, 사용 취소 기록은 항상 남는다", async () => {
  const wallet = async (uid: string) => {
    const lots = await db.select().from(pointLots).where(eq(pointLots.userId, uid));
    const txs = await db.select().from(pointTransactions).where(eq(pointTransactions.userId, uid)).orderBy(asc(pointTransactions.createdAt));
    return { balance: await getBalance(uid), lots: lots.reduce((s, l) => s + l.remaining, 0), ledger: txs.reduce((s, t) => s + t.amount, 0), txs };
  };
  for (const outcome of ["completed", "released"] as const) {
    const { order, uid } = await paid();
    const during = await spendPoints(uid, 500, "chat", "대화", { onlyKind: "dev" });
    const afterwards = await spendPoints(uid, 300, "chat", "대화", { onlyKind: "dev" });
    const bank = firstPay(order, "timeout");
    const input = await request(order.id, undefined, "service_error");
    assert.equal((await submitOrderRefund(input, admin)).status, "pending");
    assert.equal(await getBalance(uid), 0);
    // 환불 결과를 모르는 동안 실패한 답변: 지갑에 돌려주지 않고 그 환불 요청에 묶는다.
    await refundPoints(uid, during, "답변 실패");
    let state = await wallet(uid);
    assert.equal(state.balance, 0);
    assert.equal(state.lots, 0);
    assert.equal(state.ledger, 0);
    const [held] = await db.select().from(orderRefunds).where(eq(orderRefunds.id, input.id));
    assert.deepEqual(
      held.lots.filter((l) => l.late).map((l) => l.take),
      [500],
    );
    assert.equal((await submitOrderRefund(input, admin)).status, "pending");
    if (outcome === "completed") {
      bank.canceled = 5000;
      assert.equal((await reconcileOrderRefund(input.id, admin, "check")).status, "completed");
      assert.equal(await getBalance(uid), 0);
      // 환불이 끝난 뒤 실패한 답변도 사용 취소 기록(제작자 정산용)을 남기고, 같은 몫을 결제 환불 회수로 뺀다.
      await refundPoints(uid, afterwards, "답변 실패");
      state = await wallet(uid);
      assert.equal(state.balance, 0);
      assert.equal(state.ledger, 0);
      const last = state.txs.slice(-2).map((t) => [t.type, t.amount]);
      assert.deepEqual(last, [["refund", 300], ["order_refund", -300]]);
    } else {
      await db.update(orderRefunds).set({ createdAt: new Date(Date.now() - 180_000) }).where(eq(orderRefunds.id, input.id));
      assert.equal((await reconcileOrderRefund(input.id, admin, "release")).status, "failed");
      // 보류 해제는 처음 회수한 몫과 기다리는 동안 묶어 둔 몫을 함께 돌려준다.
      state = await wallet(uid);
      assert.equal(state.balance, 5250 - 300);
      assert.equal(state.lots, state.balance);
      assert.equal(state.ledger, state.balance);
      await refundPoints(uid, afterwards, "답변 실패");
      assert.equal(await getBalance(uid), 5250);
    }
  }
});

test("시작된 이용권은 미사용 확인 후 취소하고 뒤에 이어 산 이용권의 전체 기간을 보존한다", async () => {
  const { order, uid } = await paid({ pass: true });
  const second = await grantPass(uid, "memory-plus-30", null);
  const bank = firstPay(order);
  const input = await request(order.id);
  await assert.rejects(submitOrderRefund(input, admin), /미사용/);
  await submitOrderRefund({ ...input, unusedPassConfirmed: true }, admin);
  const [next] = await activePasses(uid);
  assert.equal(next.id, second.id);
  assert.ok(next.startsAt <= new Date());
  assert.equal(+next.expiresAt - +next.startsAt, +second.expiresAt - +second.startsAt);
  assert.equal(bank.canceled, 4900);
});

test("이전 주문은 일치하는 충전 원장만 연결하며 겹치는 원장은 회수하지 않는다", async () => {
  const { order, uid } = await paid();
  firstPay(order);
  await db.update(pointLots).set({ orderId: null }).where(eq(pointLots.orderId, order.id));
  await submitOrderRefund(await request(order.id, 1000), admin);
  const originalLots = await db.select().from(pointLots).where(eq(pointLots.orderId, order.id));
  assert.equal(originalLots.length, 2);
  const second = await paid({ buyer: uid });
  await db.update(pointLots).set({ orderId: null }).where(eq(pointLots.orderId, second.order.id));
  assert.match((await orderRefundDetails(second.order.id))!.terms.blocked!, /특정할 수 없어요/);
});

test("토스 원거래의 조회·취소는 paymentKey와 멱등키로 대조한다", async () => {
  const { order, uid } = await paid({ provider: "toss" });
  process.env.TOSS_SECRET_KEY = "live_sk_fixture";
  let sent = 0;
  const input = await request(order.id, 1250);
  globalThis.fetch = async (url, init) => {
    assert.ok(String(url).startsWith("https://api.tosspayments.com/v1/payments/test-payment-key"));
    if (init?.method === "POST") {
      assert.equal(new Headers(init.headers).get("idempotency-key"), input.id);
      sent++;
    }
    return Response.json({
      orderId: order.id,
      paymentKey: "test-payment-key",
      totalAmount: 5000,
      balanceAmount: sent ? 3750 : 5000,
      status: sent ? "PARTIAL_CANCELED" : "DONE",
    });
  };
  await submitOrderRefund(input, admin);
  assert.equal(sent, 1);
  assert.equal(await getBalance(uid), 3750);
  delete process.env.TOSS_SECRET_KEY;
});

test("환불하면 추천 제작자의 팬 유입 플로린을 환불 비율만큼, 전액 환불이면 친구 초대 보상의 남은 크라운까지 회수한다", async () => {
  const creator = randomUUID();
  const buyer = randomUUID();
  await db.insert(user).values([
    { id: creator, name: "추천 제작자", email: creator + "@test.local", emailVerified: true, creatorGrade: "sprout" },
    { id: buyer, name: "주문자", email: buyer + "@test.local", emailVerified: true },
  ]);
  await db.insert(referrals).values({ refereeId: buyer, referrerId: creator });
  const { order } = await paid({ provider: "toss", buyer });
  const stars = async () => (await db.select({ stars: user.stars }).from(user).where(eq(user.id, creator)))[0].stars;
  assert.equal(await stars(), 250);
  assert.equal(await getBalance(creator), 1000);
  assert.equal(await getBalance(buyer), 6250);
  // 제작자가 보상 일부를 이미 쓰고 교환했다.
  await spendPoints(creator, 400, "image", "사용");
  await spendStars(creator, 200, "exchange", "교환");
  process.env.TOSS_SECRET_KEY = "live_sk_fixture";
  let canceled = 0;
  globalThis.fetch = async (_url, init) => {
    if (init?.method === "POST") canceled += JSON.parse(String(init.body)).cancelAmount;
    const balance = order.amount - canceled;
    return Response.json({
      orderId: order.id,
      paymentKey: "test-payment-key",
      totalAmount: order.amount,
      balanceAmount: balance,
      status: balance === 0 ? "CANCELED" : balance === order.amount ? "DONE" : "PARTIAL_CANCELED",
    });
  };
  try {
    assert.equal((await submitOrderRefund(await request(order.id, 1000), admin)).status, "completed");
    assert.equal(await stars(), 0);
    assert.equal(await getBalance(creator), 600);
    assert.equal((await submitOrderRefund(await request(order.id), admin)).status, "completed");
  } finally {
    delete process.env.TOSS_SECRET_KEY;
  }
  assert.equal(canceled, 5000);
  // 이미 교환한 몫은 음수 잔액으로 남겨 이후 적립에서 메운다.
  assert.equal(await stars(), -200);
  const fan = await db.select().from(starTransactions).where(eq(starTransactions.orderId, order.id)).orderBy(asc(starTransactions.createdAt));
  assert.deepEqual(
    fan.map((t) => [t.userId, t.type, t.amount]),
    [
      [creator, "fan", 250],
      [creator, "fan", -50],
      [creator, "fan", -200],
    ],
  );
  assert.equal(await getBalance(creator), 0);
  assert.equal(await getBalance(buyer), 0);
  const [last] = await db
    .select()
    .from(pointTransactions)
    .where(eq(pointTransactions.userId, creator))
    .orderBy(desc(pointTransactions.createdAt))
    .limit(1);
  assert.deepEqual([last.type, last.amount, last.bonusAmount, last.description], ["order_refund", -600, -600, "친구 초대 보상 · " + order.orderName]);
  const rewards = await db.select().from(pointLots).where(eq(pointLots.rewardOrderId, order.id));
  assert.deepEqual(rewards.map((l) => l.remaining), [0, 0]);
});

test("보류된 이용권 미취소 확인은 원기간을 복구하고 이미 마친 요청을 다시 처리하지 않는다", async () => {
  const { order, uid } = await paid({ pass: true });
  firstPay(order, "timeout");
  const input = await request(order.id);
  await submitOrderRefund({ ...input, unusedPassConfirmed: true }, admin);
  assert.equal((await activePasses(uid)).length, 0);
  await db
    .update(orderRefunds)
    .set({ createdAt: new Date(Date.now() - 125_000) })
    .where(eq(orderRefunds.id, input.id));
  assert.equal((await reconcileOrderRefund(input.id, admin, "release")).status, "failed");
  assert.equal((await activePasses(uid)).length, 1);
  assert.equal((await db.select().from(userPasses).where(eq(userPasses.orderId, order.id)))[0].refundHeld, false);
});

test("부분취소 중복 처리 중인 응답은 조회에 늦게 반영돼도 보류를 풀지 않는다", async () => {
  const { order, uid } = await paid();
  const bank = firstPay(order, "duplicate");
  const input = await request(order.id, 1000);
  assert.equal((await submitOrderRefund(input, admin)).status, "pending");
  assert.equal(await getBalance(uid), 4000);
  bank.canceled = 1000;
  assert.equal((await reconcileOrderRefund(input.id, admin, "check")).status, "completed");
});

test("퍼스트페이 조회의 선택 필드는 거래 상태와 잔액으로 대조하고 잘못된 주문·상충하는 금액은 거절한다", async () => {
  const { order } = await paid();
  const response = {
    mxId: "testcorp",
    mxIssueNo: order.id,
    mxIssueDate: firstPayIssueDate(order.createdAt),
    totalAmount: 5000,
    remainAmount: 3000,
    transaction: "PARTIAL_CANCELLED",
  };
  const mock = (patch: Record<string, unknown>) => {
    globalThis.fetch = async () => Response.json({ code: "200", data: { ...response, ...patch } });
  };
  mock({});
  assert.equal(await firstPayRefundedAmount(order), 2000);
  mock({ cancelAmount: 400 });
  await assert.rejects(firstPayRefundedAmount(order), /대조/);
  mock({ mxIssueNo: "different-order" });
  await assert.rejects(firstPayRefundedAmount(order), /원거래/);
  mock({ replyCode: "P502" });
  await assert.rejects(firstPayRefundedAmount(order), /원거래/);
  // 금액 필드는 문서상 모두 선택 항목이다. 금액이 없으면 전액 승인·전액 취소 상태만 믿고, 부분 취소는 거절한다.
  const bare = { mxId: "testcorp", mxIssueNo: order.id, mxIssueDate: firstPayIssueDate(order.createdAt), replyCode: "0000" };
  const only = (patch: Record<string, unknown>) => {
    globalThis.fetch = async () => Response.json({ code: "200", data: { ...bare, ...patch } });
  };
  only({ transaction: "APPROVED" });
  assert.equal(await firstPayRefundedAmount(order), 0);
  only({ transaction: "approval", amount: "5,000" });
  assert.equal(await firstPayRefundedAmount(order), 0);
  only({ transaction: "CANCELLED" });
  assert.equal(await firstPayRefundedAmount(order), 5000);
  only({ transaction: "CANCELLED", totalAmount: 5000, cancelAmount: "", remainAmount: null });
  assert.equal(await firstPayRefundedAmount(order), 5000);
  only({ transaction: "PARTIAL_CANCELLED" });
  await assert.rejects(firstPayRefundedAmount(order), /대조/);
  only({ transaction: "APPROVED", totalAmount: 4900 });
  await assert.rejects(firstPayRefundedAmount(order), /대조/);
  only({ transaction: "ISSUED" });
  await assert.rejects(firstPayRefundedAmount(order), /대조/);
  only({ transaction: "APPROVED", cancelAmount: "1,000", remainAmount: "4,000", totalAmount: "5,000" });
  await assert.rejects(firstPayRefundedAmount(order), /대조/);
  only({ transaction: "PARTIAL_CANCELLED", cancelAmount: "1,000", remainAmount: "4,000", totalAmount: "5,000" });
  assert.equal(await firstPayRefundedAmount(order), 1000);
  // 운영계 실응답(2026-12-04). 승인 상태인데 취소액 = 결제액이고, 취소가 P568로 거절된 뒤에는 상태만 CANCELLED로 바뀌고
  // replyCode에 마지막 거래 응답이 실렸다. 실제 취소 여부를 알 수 없으니 자동 판정하지 않는다(관리자 직접 확인).
  only({ transaction: "APPROVED", amount: 5000, totalAmount: 5000, cancelAmount: 5000, remainAmount: 0 });
  await assert.rejects(firstPayRefundedAmount(order), /대조/);
  only({ transaction: "CANCELLED", amount: 5000, totalAmount: 5000, cancelAmount: 5000, remainAmount: 0, replyCode: "P568" });
  await assert.rejects(firstPayRefundedAmount(order), /원거래/);
});

test("기한 경과 일반 환불은 수수료 차감 후 금액만 카드에서 취소하고 원금에 해당하는 크라운을 회수한다", async () => {
  const { order, uid } = await paid();
  const bank = firstPay(order);
  await db
    .update(orders)
    .set({ paidAt: new Date(Date.now() - 10 * 86_400_000) })
    .where(eq(orders.id, order.id));
  const refund = await submitOrderRefund(await request(order.id, 4000), admin);
  assert.deepEqual([refund.amount, refund.fee, bank.canceled, await getBalance(uid)], [3000, 1000, 3000, 1000]);
});

test("원거래 조회가 안 되면 관리자 직접 확인으로만 환불·정리하고, 조회와 다른 판단은 거절한다", async () => {
  const { order, uid } = await paid();
  const bank = firstPay(order, "timeout");
  const bankFetch = globalThis.fetch;
  let inquiryDown = true;
  globalThis.fetch = async (input, options) => {
    if (inquiryDown && String(input).endsWith("inquiry-overview")) {
      return Response.json({ code: "9004", message: "존재하지 않는 주문번호", data: null });
    }
    return bankFetch(input, options);
  };
  assert.equal((await orderRefundDetails(order.id))!.gateway?.canceled, null);

  // 직접 확인 없이는 결제사에 취소를 보내지 않는다.
  const input = await request(order.id, 1000);
  await assert.rejects(submitOrderRefund(input, admin), /직접 확인/);
  assert.equal(bank.calls.filter((c) => !c.path.endsWith("inquiry-overview")).length, 0);

  // 직접 확인하면 취소를 보내고, 응답이 끊기면 재화를 보류한 채 기다린다.
  const held = await submitOrderRefund({ ...input, manualConfirmed: true }, admin);
  assert.equal(held.status, "pending");
  assert.equal(await getBalance(uid), 4000);
  await assert.rejects(reconcileOrderRefund(held.id, admin, "check"), /직접 확인/);
  await assert.rejects(reconcileOrderRefund(held.id, admin, "manual_complete"), /메모/);
  const done = await reconcileOrderRefund(held.id, admin, "manual_complete", "가맹점 관리자에서 1,000원 취소 확인");
  assert.equal(done.status, "completed");
  assert.equal((await orderRefundDetails(order.id))!.order.refundedAmount, 1000);
  assert.equal(await getBalance(uid), 4000);
  const logs = await db.select().from(adminActions).where(eq(adminActions.targetId, order.id));
  assert.ok(logs.some((l) => l.action === "결제 환불 사전 대조 생략"));
  assert.ok(logs.some((l) => l.action === "결제 환불 완료" && l.note.includes("직접 확인")));

  // 미취소 직접 확인은 2분 뒤에만 보류를 풀고 재화를 돌려준다.
  const second = await submitOrderRefund({ ...(await request(order.id, 500)), manualConfirmed: true }, admin);
  assert.equal(second.status, "pending");
  assert.equal(await getBalance(uid), 3500);
  await assert.rejects(reconcileOrderRefund(second.id, admin, "manual_release", "미취소 확인"), /2분/);
  await db.update(orderRefunds).set({ createdAt: new Date(Date.now() - 180_000) }).where(eq(orderRefunds.id, second.id));
  assert.equal((await reconcileOrderRefund(second.id, admin, "manual_release", "가맹점 관리자에 취소 없음")).status, "failed");
  assert.equal(await getBalance(uid), 4000);

  // 조회가 다시 되면 조회 결과를 따르고, 그와 다른 직접 판단은 거절한다.
  inquiryDown = false;
  bank.canceled = 1000;
  const third = await submitOrderRefund(await request(order.id, 300), admin);
  assert.equal(third.status, "pending");
  await assert.rejects(reconcileOrderRefund(third.id, admin, "manual_complete", "취소된 것 같음"), /아직 이 취소가 없어요/);
  bank.canceled = 1300;
  await assert.rejects(reconcileOrderRefund(third.id, admin, "manual_release", "미취소"), /보류를 풀 수 없어요/);
  assert.equal((await reconcileOrderRefund(third.id, admin, "check")).status, "completed");
  assert.equal((await orderRefundDetails(order.id))!.order.refundedAmount, 1300);
});

test("토스 심사 주문은 KPN 운영 중에도 테스트 시크릿으로만 조회하고 부분·전액 환불한다", async (t) => {
  const { order, uid } = await paid({ provider: "toss_test" });
  process.env.TOSS_TEST_SECRET_KEY = "test_sk_fixture";
  process.env.TOSS_SECRET_KEY = "live_sk_legacy_fixture";
  t.after(() => {
    delete process.env.TOSS_TEST_SECRET_KEY;
    delete process.env.TOSS_SECRET_KEY;
  });
  let balance = order.amount;
  const cancellations: number[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Basic " + Buffer.from("test_sk_fixture:").toString("base64"));
    const cancel = init?.method === "POST";
    assert.equal(String(url), "https://api.tosspayments.com/v1/payments/test-payment-key" + (cancel ? "/cancel" : ""));
    if (cancel) {
      const { cancelAmount } = JSON.parse(String(init?.body));
      balance -= cancelAmount;
      cancellations.push(cancelAmount);
    }
    return Response.json({
      orderId: order.id, paymentKey: "test-payment-key", totalAmount: order.amount,
      balanceAmount: balance, status: balance === 0 ? "CANCELED" : balance === order.amount ? "DONE" : "PARTIAL_CANCELED",
    });
  };
  const half = await request(order.id, 2500);
  assert.equal((await submitOrderRefund(half, admin)).status, "completed");
  assert.equal((await submitOrderRefund(half, admin)).status, "completed");
  assert.equal((await submitOrderRefund(await request(order.id), admin)).status, "completed");
  assert.deepEqual(cancellations, [2500, 2500]);
  assert.equal(await getBalance(uid), 0);
});
