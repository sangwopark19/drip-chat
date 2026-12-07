import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adminActions, notifications, orderRefunds, orders, refundRequests, user } from "@/db/schema";
import { orderRefundDetails, submitOrderRefund } from "@/lib/order-refunds";
import { fulfillOrder } from "@/lib/payments";
import { getBalance, spendPoints } from "@/lib/points";
import { quoteRefund, refundDueAt } from "@/lib/refund-policy";
import { cancelRefundRequest, createRefundRequest, previewRefundRequest, rejectRefundRequest } from "@/lib/refund-requests";

/*
 * 상점 결제 내역의 환불 신청: 신청은 기록만 남기고(크라운·카드는 그대로), 관리자가 환불 관리에서 처리할 때 닫힌다.
 * 모의 결제 주문으로 확인한다(결제사 호출 없음).
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
const admin = "refund-request-admin";
const DAY = 86_400_000;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: admin, name: "관리자", email: "refund-request-admin@test.local", role: "admin" });
});
after(() => closeDb());

/** 결제 5,000원 → 충전 5,000개 + 보너스 250개 (이용권은 4,900원) */
async function paid(options: { pass?: boolean } = {}) {
  const uid = randomUUID();
  await db.insert(user).values({ id: uid, name: "주문자", email: uid + "@test.local" });
  const [order] = await db
    .insert(orders)
    .values({
      id: "ord_" + randomUUID().slice(0, 24),
      userId: uid,
      kind: options.pass ? "pass" : "charge",
      productId: options.pass ? "memory-plus-30" : "drip-5000",
      orderName: options.pass ? "메모리+ 30일" : "크라운 5,000 (+250)",
      amount: options.pass ? 4900 : 5000,
      provider: "mock",
    })
    .returning();
  await fulfillOrder(order.id, { paymentKey: "mock", method: "모의 결제" });
  return { order, uid };
}

/** 회원 화면과 같은 순서: 조건을 받아 금액을 계산한 뒤 신청한다 */
async function ask(uid: string, orderId: string, crowns?: number, reason = "") {
  const preview = await previewRefundRequest(uid, orderId);
  const quote = quoteRefund(preview.terms, "withdrawal", crowns ?? preview.terms.crownsLeft);
  if (typeof quote === "string") throw new Error(quote);
  return createRefundRequest(uid, { orderId, crowns: quote.crowns, reason, expectedAmount: quote.amount });
}

const openRequests = (orderId: string) =>
  db
    .select()
    .from(refundRequests)
    .where(and(eq(refundRequests.orderId, orderId), eq(refundRequests.status, "requested")));

test("신청하면 예상 환불 금액과 함께 대기 건으로 남고, 크라운과 주문은 그대로이며 회원에게 접수 알림이 간다", async () => {
  const { order, uid } = await paid();
  const preview = await previewRefundRequest(uid, order.id);
  assert.equal(preview.terms.blocked, null);
  assert.deepEqual(quoteRefund(preview.terms, "withdrawal", preview.terms.crownsLeft), { amount: 5000, fee: 0, crowns: 5000, bonus: 250 });

  const request = await ask(uid, order.id, undefined, "잘못 결제했어요");
  assert.equal(request.status, "requested");
  assert.deepEqual(
    { crowns: request.crowns, amount: request.quotedAmount, fee: request.quotedFee, bonus: request.quotedBonus, reason: request.reason },
    { crowns: 5000, amount: 5000, fee: 0, bonus: 250, reason: "잘못 결제했어요" },
  );
  // 신청만으로는 아무것도 회수하지 않는다(자동 환불 없음).
  assert.equal(await getBalance(uid), 5250);
  const [unchanged] = await db.select().from(orders).where(eq(orders.id, order.id));
  assert.deepEqual({ status: unchanged.status, refunded: unchanged.refundedAmount }, { status: "paid", refunded: 0 });
  assert.equal((await db.select().from(orderRefunds).where(eq(orderRefunds.orderId, order.id))).length, 0);

  // 관리자 주문 상세가 읽는 대기 건
  const details = (await orderRefundDetails(order.id))!;
  assert.equal(details.requests.length, 1);
  assert.equal(details.requests[0].id, request.id);

  const [notice] = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, uid), eq(notifications.title, "환불 신청을 접수했어요")));
  assert.ok(notice.body.includes("예상 환불 금액 ₩5,000"));
  assert.equal(notice.href, "/store?tab=history&view=orders");
  assert.ok(+refundDueAt(request.createdAt) > +request.createdAt);
});

test("같은 결제는 한 번만 신청할 수 있고, 남의 결제는 조회도 신청도 할 수 없다", async () => {
  const { order, uid } = await paid();
  const other = await paid();
  await ask(uid, order.id);
  assert.equal((await previewRefundRequest(uid, order.id)).terms.blocked, "이미 환불을 신청한 결제예요.");
  await assert.rejects(createRefundRequest(uid, { orderId: order.id, crowns: 5000, reason: "", expectedAmount: 5000 }), /이미 환불을 신청한 결제/);
  assert.equal((await openRequests(order.id)).length, 1);

  await assert.rejects(previewRefundRequest(other.uid, order.id), /주문을 찾을 수 없어요/);
  await assert.rejects(createRefundRequest(other.uid, { orderId: order.id, crowns: 5000, reason: "", expectedAmount: 5000 }), /주문을 찾을 수 없어요/);
});

test("화면에 보여 준 금액과 서버 계산이 다르면 접수하지 않고, 쓴 만큼 줄어든 금액으로 다시 신청한다", async () => {
  const { order, uid } = await paid();
  // 보너스 250개를 먼저 쓰고 충전분 1,000개를 쓴다.
  await spendPoints(uid, 1250, "chat", "대화");
  await assert.rejects(createRefundRequest(uid, { orderId: order.id, crowns: 5000, reason: "", expectedAmount: 5000 }), /남은 충전 크라운 범위/);
  await assert.rejects(createRefundRequest(uid, { orderId: order.id, crowns: 4000, reason: "", expectedAmount: 5000 }), /환불 금액이 달라졌어요/);
  assert.equal((await openRequests(order.id)).length, 0);

  const request = await ask(uid, order.id);
  assert.deepEqual({ crowns: request.crowns, amount: request.quotedAmount, bonus: request.quotedBonus }, { crowns: 4000, amount: 4000, bonus: 0 });
  // 일부만 신청할 수도 있다.
  await cancelRefundRequest(uid, request.id);
  const partial = await ask(uid, order.id, 1500);
  assert.deepEqual({ crowns: partial.crowns, amount: partial.quotedAmount }, { crowns: 1500, amount: 1500 });
});

test("결제 7일 뒤에 신청하면 수수료(10%, 최소 1,000원)를 뺀 금액을 보여 준다", async () => {
  const { order, uid } = await paid();
  await db.update(orders).set({ paidAt: new Date(Date.now() - 8 * DAY) }).where(eq(orders.id, order.id));
  const request = await ask(uid, order.id);
  assert.deepEqual({ amount: request.quotedAmount, fee: request.quotedFee, crowns: request.crowns }, { amount: 4000, fee: 1000, crowns: 5000 });
});

test("7일 이내에 신청한 결제는 7일이 지난 뒤 처리해도 수수료 없이 환불하고, 환불이 끝나면 신청이 완료로 닫힌다", async () => {
  const { order, uid } = await paid();
  const request = await ask(uid, order.id);
  // 신청은 결제 6일째에 했고, 지금은 9일째라고 가정한다.
  await db.update(orders).set({ paidAt: new Date(Date.now() - 9 * DAY) }).where(eq(orders.id, order.id));
  await db.update(refundRequests).set({ createdAt: new Date(Date.now() - 3 * DAY) }).where(eq(refundRequests.id, request.id));

  const details = (await orderRefundDetails(order.id))!;
  assert.equal(details.terms.withinWeek, true);
  const expected = quoteRefund(details.terms, "withdrawal", request.crowns);
  assert.deepEqual(expected, { amount: 5000, fee: 0, crowns: 5000, bonus: 250 });
  if (typeof expected === "string") throw new Error(expected);

  const refund = await submitOrderRefund(
    { id: randomUUID(), orderId: order.id, mode: "withdrawal", expected, reason: "회원 환불 신청", previousAmount: 0, unusedPassConfirmed: false, external: false },
    admin,
  );
  assert.equal(refund.status, "completed");
  assert.equal(await getBalance(uid), 0);

  const [closed] = await db.select().from(refundRequests).where(eq(refundRequests.id, request.id));
  assert.deepEqual({ status: closed.status, refundId: closed.refundId, handledBy: closed.handledBy }, { status: "completed", refundId: refund.id, handledBy: admin });
  assert.ok(closed.handledAt);
  // 끝난 신청은 회원이 취소하거나 관리자가 반려할 수 없다.
  await assert.rejects(cancelRefundRequest(uid, request.id), /이미 처리된 신청/);
  await assert.rejects(rejectRefundRequest(admin, request.id, "늦었어요"), /이미 처리된 신청/);
});

test("신청을 거두면 7일 기준이 다시 지금으로 돌아가 수수료가 붙는다", async () => {
  const { order, uid } = await paid();
  const request = await ask(uid, order.id);
  await db.update(orders).set({ paidAt: new Date(Date.now() - 9 * DAY) }).where(eq(orders.id, order.id));
  await db.update(refundRequests).set({ createdAt: new Date(Date.now() - 3 * DAY) }).where(eq(refundRequests.id, request.id));
  assert.equal((await orderRefundDetails(order.id))!.terms.withinWeek, true);

  const canceled = await cancelRefundRequest(uid, request.id);
  assert.equal(canceled.status, "canceled");
  assert.equal((await orderRefundDetails(order.id))!.terms.withinWeek, false);
  const again = await ask(uid, order.id);
  assert.deepEqual({ amount: again.quotedAmount, fee: again.quotedFee }, { amount: 4000, fee: 1000 });
  // 남의 신청은 취소할 수 없다.
  await assert.rejects(cancelRefundRequest(randomUUID(), again.id), /환불 신청을 찾을 수 없어요/);
});

test("관리자가 반려하면 사유가 회원 알림과 관리자 기록에 남고, 회원은 다시 신청할 수 있다", async () => {
  const { order, uid } = await paid();
  const request = await ask(uid, order.id);
  const rejected = await rejectRefundRequest(admin, request.id, "이벤트로 받은 충전분이라 환불할 수 없어요");
  assert.deepEqual({ status: rejected.status, reply: rejected.reply, handledBy: rejected.handledBy }, { status: "rejected", reply: "이벤트로 받은 충전분이라 환불할 수 없어요", handledBy: admin });
  const [notice] = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, uid), eq(notifications.title, "환불 신청을 처리하지 못했어요")));
  assert.ok(notice.body.startsWith("이벤트로 받은 충전분이라 환불할 수 없어요"));
  const [log] = await db
    .select()
    .from(adminActions)
    .where(and(eq(adminActions.targetId, order.id), eq(adminActions.action, "환불 신청 반려")));
  assert.equal(log.adminId, admin);
  assert.equal(await getBalance(uid), 5250);

  assert.equal((await previewRefundRequest(uid, order.id)).terms.blocked, null);
  assert.equal((await ask(uid, order.id)).status, "requested");
});

test("관리자가 환불을 처리하는 중인 결제는 새로 신청하거나 신청을 거둘 수 없다", async () => {
  const { order, uid } = await paid();
  const request = await ask(uid, order.id);
  // 결제사 결과를 기다리는 환불(pending)이 있는 상태
  const [pending] = await db
    .insert(orderRefunds)
    .values({ id: randomUUID(), orderId: order.id, adminId: admin, reason: "회원 환불 신청", mode: "withdrawal", status: "pending", previousAmount: 0, amount: 5000, fee: 0, lots: [] })
    .returning();
  await assert.rejects(cancelRefundRequest(uid, request.id), /환불을 처리하고 있어 취소할 수 없어요/);
  await assert.rejects(rejectRefundRequest(admin, request.id, "반려"), /처리 중인 환불이 있어요/);
  assert.equal((await openRequests(order.id)).length, 1);

  const other = await paid();
  await db.insert(orderRefunds).values({ ...pending, id: randomUUID(), orderId: other.order.id });
  assert.equal((await previewRefundRequest(other.uid, other.order.id)).terms.blocked, "이 결제는 환불을 처리하고 있어요.");
  await assert.rejects(createRefundRequest(other.uid, { orderId: other.order.id, crowns: 5000, reason: "", expectedAmount: 5000 }), /환불을 처리하고 있어요/);
});

test("이용권은 7일 이내에만 신청할 수 있고, 결제가 끝나지 않았거나 전액 환불된 주문은 받지 않는다", async () => {
  const { order, uid } = await paid({ pass: true });
  const request = await ask(uid, order.id);
  assert.deepEqual({ crowns: request.crowns, amount: request.quotedAmount, fee: request.quotedFee }, { crowns: 0, amount: 4900, fee: 0 });
  await cancelRefundRequest(uid, request.id);
  await db.update(orders).set({ paidAt: new Date(Date.now() - 8 * DAY) }).where(eq(orders.id, order.id));
  await assert.rejects(ask(uid, order.id), /이용권의 일반 청약철회 기간이 지났어요/);

  const done = await paid();
  await db.update(orders).set({ status: "canceled", refundedAmount: 5000 }).where(eq(orders.id, done.order.id));
  assert.equal((await previewRefundRequest(done.uid, done.order.id)).terms.blocked, "결제가 끝난 주문만 환불을 신청할 수 있어요.");
  await assert.rejects(createRefundRequest(done.uid, { orderId: done.order.id, crowns: 5000, reason: "", expectedAmount: 5000 }), /결제가 끝난 주문만/);
});
