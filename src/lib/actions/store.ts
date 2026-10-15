"use server";

import { createHash } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { autoRecharges } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { isSuspended } from "@/lib/moderation";
import { findPassProduct } from "@/lib/passes";
import { createOrder, failOrder, findChargeProduct, paymentProvider, PaymentError, payMock, type OrderKind } from "@/lib/payments";
import { getBalance } from "@/lib/points";
import { HISTORY_FILTERS, listPointHistory } from "@/lib/queries/wallet";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { AUTO_RECHARGE_THRESHOLDS } from "@/components/store/auto-recharge-options";

/*
 * 상점 결제 액션. 금액·상품명은 항상 서버의 상품 정의(createOrder)로 정한다.
 * 클라이언트는 상품 ID만 보낸다.
 */

const productSchema = z.object({
  kind: z.enum(["charge", "pass"]),
  productId: z.string().min(1).max(64),
});

function productExists(kind: OrderKind, productId: string) {
  return kind === "charge" ? Boolean(findChargeProduct(productId)) : Boolean(findPassProduct(productId));
}

async function buyer() {
  const current = await getCurrentUser();
  if (!current) return { error: "로그인이 필요합니다" } as const;
  if (isSuspended(current)) return { error: "이용이 제한된 계정은 결제할 수 없어요" } as const;
  if (!(await rateLimit(`checkout:${current.id}`, 20, 600))) return { error: "결제 요청이 너무 많아요. 잠시 후 다시 시도해 주세요" } as const;
  return { current } as const;
}

/** 모의 결제: 결제 없이 바로 지급한다 (개발·테스트 환경 전용). */
export async function purchaseMock(input: { kind: OrderKind; productId: string }): Promise<
  ActionResult<{ orderName: string; kind: OrderKind; balance: number }>
> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success || !productExists(parsed.data.kind, parsed.data.productId)) return fail("존재하지 않는 상품입니다");
  if (paymentProvider() !== "mock") return fail("모의 결제를 쓸 수 없는 환경이에요");
  const auth = await buyer();
  if (!auth.current) return fail(auth.error);

  try {
    const order = await payMock(auth.current.id, parsed.data.kind, parsed.data.productId);
    if (order.status !== "paid") return fail("결제를 완료하지 못했어요");
    const balance = await getBalance(auth.current.id);
    refresh();
    return ok({ orderName: order.orderName, kind: parsed.data.kind, balance });
  } catch (err) {
    if (err instanceof PaymentError) return fail(err.message);
    console.error("[store:mock]", err);
    return fail("결제를 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

export type TossCheckout = {
  orderId: string;
  amount: number;
  orderName: string;
  clientKey: string;
  customerKey: string;
  customerEmail: string;
  customerName: string;
};

/**
 * 토스페이먼츠 결제창용 구매자 키. 공개된 사용자 ID를 그대로 쓰지 않고 시크릿 키로 해시해
 * 추측할 수 없게 만든다. (영문·숫자·-_=.@ 2~50자)
 */
function tossCustomerKey(userId: string) {
  const digest = createHash("sha256").update(`${process.env.TOSS_SECRET_KEY ?? ""}:${userId}`).digest("hex");
  return `cus_${digest.slice(0, 40)}`;
}

/** 토스페이먼츠: 주문을 먼저 저장하고 결제창에 넘길 값을 돌려준다. 승인은 successUrl에서 서버가 한다. */
export async function startTossCheckout(input: { kind: OrderKind; productId: string }): Promise<ActionResult<TossCheckout>> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success || !productExists(parsed.data.kind, parsed.data.productId)) return fail("존재하지 않는 상품입니다");
  if (paymentProvider() !== "toss") return fail("지금은 카드 결제를 이용할 수 없어요");
  const auth = await buyer();
  if (!auth.current) return fail(auth.error);

  try {
    const order = await createOrder(auth.current.id, parsed.data.kind, parsed.data.productId);
    return ok({
      orderId: order.id,
      amount: order.amount,
      orderName: order.orderName,
      clientKey: process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY ?? "",
      customerKey: tossCustomerKey(auth.current.id),
      customerEmail: auth.current.email,
      customerName: auth.current.name,
    });
  } catch (err) {
    if (err instanceof PaymentError) return fail(err.message);
    console.error("[store:toss]", err);
    return fail("주문을 만들지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

/** 결제창을 닫거나 결제창 호출에 실패한 주문을 실패로 표시한다. */
export async function abandonTossCheckout(input: { orderId: string; code?: string; message?: string }): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const orderId = z.string().regex(/^ord_[A-Za-z0-9_-]{6,60}$/).safeParse(input.orderId);
  if (!orderId.success) return fail("주문을 찾을 수 없습니다");
  const reason = [input.code, input.message].filter(Boolean).join(": ").slice(0, 300) || "결제 취소";
  await failOrder(orderId.data, current.id, reason);
  return ok(undefined);
}

// ── 자동 충전 ─────────────────────────────────────────────────────────

const autoRechargeSchema = z.object({
  enabled: z.boolean(),
  threshold: z.number().int().refine((v) => (AUTO_RECHARGE_THRESHOLDS as readonly number[]).includes(v), "기준 잔액을 다시 골라 주세요"),
  productId: z.string().refine((id) => Boolean(findChargeProduct(id)), "충전 상품을 다시 골라 주세요"),
});

export async function saveAutoRecharge(input: { enabled: boolean; threshold: number; productId: string }): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (paymentProvider() !== "mock") return fail("자동 충전은 카드 자동결제 연동 후 이용할 수 있어요");
  const parsed = autoRechargeSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "설정을 확인해 주세요");

  const values = { ...parsed.data, ...(parsed.data.enabled ? { failCount: 0 } : {}) };
  await db
    .insert(autoRecharges)
    .values({ userId: current.id, ...values })
    .onConflictDoUpdate({ target: autoRecharges.userId, set: values });
  refresh();
  return ok(undefined);
}

// ── 이용 내역 ─────────────────────────────────────────────────────────

const historySchema = z.object({
  filter: z.enum(HISTORY_FILTERS),
  cursor: z.object({ createdAt: z.iso.datetime({ offset: true }), id: z.uuid() }),
});

/** 드립 내역 더 보기 */
export async function loadPointHistory(input: { filter: string; cursor: { createdAt: string; id: string } }) {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = historySchema.safeParse(input);
  if (!parsed.success) return fail("내역을 불러오지 못했어요");
  const page = await listPointHistory(current.id, parsed.data);
  return ok(page);
}
