import "server-only";
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/db";
import { autoRecharges, orders, type Order } from "@/db/schema";
import { CHARGE_PRODUCTS, MOCK_PAYMENTS_ENABLED, POINT_NAME } from "@/lib/config";
import { notify } from "@/lib/notifications";
import { findPassProduct, grantPass } from "@/lib/passes";
import { grantPoints } from "@/lib/points";

/*
 * 결제 주문. 결제사는 환경 변수로 고른다.
 * - toss: NEXT_PUBLIC_TOSS_CLIENT_KEY + TOSS_SECRET_KEY 가 있으면 토스페이먼츠 결제창(v2)
 *   https://docs.tosspayments.com/guides/v2/payment-window/integration
 * - mock: 개발 환경(또는 ENABLE_MOCK_PAYMENTS=true)에서 결제 없이 바로 지급
 * 금액은 항상 서버의 상품 정의로 정하고, 승인 시 주문 금액과 대조한다.
 */

export type PaymentProvider = "toss" | "mock" | "none";
export type OrderKind = "charge" | "pass";

export function paymentProvider(): PaymentProvider {
  if (process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY && process.env.TOSS_SECRET_KEY) return "toss";
  if (MOCK_PAYMENTS_ENABLED) return "mock";
  return "none";
}

export function findChargeProduct(id: string) {
  return CHARGE_PRODUCTS.find((p) => p.id === id);
}

function describe(kind: OrderKind, productId: string) {
  if (kind === "charge") {
    const p = findChargeProduct(productId);
    if (!p) return null;
    const name = `${POINT_NAME} ${p.amount.toLocaleString()}${p.bonus ? ` (+${p.bonus.toLocaleString()})` : ""}`;
    return { name, price: p.price };
  }
  const p = findPassProduct(productId);
  return p ? { name: p.name, price: p.price } : null;
}

export class PaymentError extends Error {}

export async function createOrder(userId: string, kind: OrderKind, productId: string, opts: { auto?: boolean } = {}) {
  const provider = paymentProvider();
  if (provider === "none") throw new PaymentError("현재 결제를 이용할 수 없어요");
  const info = describe(kind, productId);
  if (!info) throw new PaymentError("존재하지 않는 상품입니다");
  const [order] = await db
    .insert(orders)
    .values({
      id: `ord_${nanoid(24)}`,
      userId,
      kind,
      productId,
      orderName: info.name,
      amount: info.price,
      provider,
      auto: Boolean(opts.auto),
    })
    .returning();
  return order;
}

/**
 * 결제가 끝난 주문의 상품을 지급한다. 이미 지급했으면 아무것도 하지 않는다(멱등).
 * 상태 전환(pending → paid)과 지급을 한 트랜잭션으로 묶어, 지급이 실패하면 주문도 pending으로 남아 다시 처리할 수 있다.
 */
export async function fulfillOrder(orderId: string, payment: { paymentKey?: string; method?: string } = {}) {
  const order = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(orders)
      .set({ status: "paid", paidAt: new Date(), paymentKey: payment.paymentKey, method: payment.method })
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
      .returning();
    if (!claimed) return null;
    const userId = claimed.userId;
    // 탈퇴한 사용자의 주문(연결이 끊긴 주문)은 지급하지 않는다.
    if (!userId) return claimed;

    if (claimed.kind === "charge") {
      const product = findChargeProduct(claimed.productId);
      if (!product) throw new PaymentError("상품 정보를 찾을 수 없습니다");
      await grantPoints(userId, product.amount, "charge", `${claimed.orderName} 충전`, { kind: "paid" }, tx);
      if (product.bonus > 0) {
        await grantPoints(
          userId,
          product.bonus,
          "charge",
          `충전 보너스 ${product.bonus.toLocaleString()}${POINT_NAME}`,
          { kind: "bonus", expiresInDays: null },
          tx,
        );
      }
    } else {
      await grantPass(userId, claimed.productId, claimed.id, tx);
    }
    return claimed;
  });
  if (!order?.userId) return order;
  await notify(order.userId, {
    type: "system",
    title: order.auto ? "자동 충전이 완료됐어요" : "결제가 완료됐어요",
    body: order.orderName,
    href: order.kind === "pass" ? "/store?tab=pass" : "/store?tab=history&view=orders",
  });
  return order;
}

export async function failOrder(orderId: string, userId: string, reason: string) {
  await db
    .update(orders)
    .set({ status: "failed", failReason: reason.slice(0, 300) })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.status, "pending")));
}

/** 토스페이먼츠 결제 승인. successUrl의 amount를 주문 금액과 대조한 뒤 승인 API를 호출한다. */
export async function confirmTossPayment(userId: string, input: { orderId: string; paymentKey: string; amount: number }) {
  const [order] = await db.select().from(orders).where(and(eq(orders.id, input.orderId), eq(orders.userId, userId)));
  if (!order) throw new PaymentError("주문을 찾을 수 없습니다");
  if (order.status === "paid") return order;
  if (order.status !== "pending" || order.provider !== "toss") throw new PaymentError("처리할 수 없는 주문입니다");
  if (order.amount !== input.amount) {
    await failOrder(order.id, userId, "결제 금액 불일치");
    throw new PaymentError("결제 금액이 주문과 달라요");
  }

  const auth = Buffer.from(`${process.env.TOSS_SECRET_KEY}:`).toString("base64");
  const res = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json", "idempotency-key": order.id },
    body: JSON.stringify({ paymentKey: input.paymentKey, orderId: order.id, amount: order.amount }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as { status?: string; method?: string; message?: string; code?: string };
  if (!res.ok || body.status !== "DONE") {
    await failOrder(order.id, userId, body.message ?? `HTTP ${res.status}`);
    throw new PaymentError(body.message ?? "결제를 승인하지 못했어요");
  }
  return (await fulfillOrder(order.id, { paymentKey: input.paymentKey, method: body.method })) ?? order;
}

/** 모의 결제: 주문을 만들자마자 지급한다. */
export async function payMock(userId: string, kind: OrderKind, productId: string, opts: { auto?: boolean } = {}): Promise<Order> {
  if (paymentProvider() !== "mock") throw new PaymentError("모의 결제를 쓸 수 없는 환경이에요");
  const order = await createOrder(userId, kind, productId, opts);
  return (await fulfillOrder(order.id, { method: "모의 결제" })) ?? order;
}

/**
 * 자동 충전: 잔액이 기준 아래로 내려가면 설정한 상품을 충전한다.
 * 토스페이먼츠 자동결제(빌링)는 별도 계약이 필요해, 현재는 모의 결제 환경에서만 동작한다.
 */
export async function maybeAutoRecharge(userId: string, balance: number) {
  if (paymentProvider() !== "mock") return;
  const [setting] = await db.select().from(autoRecharges).where(eq(autoRecharges.userId, userId));
  if (!setting?.enabled || balance >= setting.threshold) return;
  // 연속 실행 방지: 1분 안에 다시 충전하지 않는다.
  if (setting.lastChargedAt && Date.now() - setting.lastChargedAt.getTime() < 60_000) return;
  await db.update(autoRecharges).set({ lastChargedAt: new Date() }).where(eq(autoRecharges.userId, userId));
  try {
    await payMock(userId, "charge", setting.productId, { auto: true });
    await db.update(autoRecharges).set({ failCount: 0 }).where(eq(autoRecharges.userId, userId));
  } catch (err) {
    console.error("[auto-recharge]", err);
    await db
      .update(autoRecharges)
      .set({ failCount: setting.failCount + 1, enabled: setting.failCount + 1 < 3 })
      .where(eq(autoRecharges.userId, userId));
  }
}
