import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import type { Executor } from "@/lib/points";
import { user, userPasses } from "@/db/schema";

/*
 * 기간제 패스. 같은 종류를 다시 사면 기존 만료 시각부터 이어 붙인다.
 * - unlimited: 스탠다드 등급 모델을 기간 동안 차감 없이 쓴다 (프리미엄 모델 제외).
 * - checkin_plus: 출석할 때마다 보너스 드립을 더 받는다.
 * - memory_plus: 세부기억을 기본 조각 수만큼 무료로 쓴다.
 */

export type PassKind = "unlimited" | "checkin_plus" | "memory_plus";

/**
 * onSale: 새로 살 수 있는지. 2026-11 정책안 v2.8에서 무제한 이용권(무료 채팅을 없애 Flash까지 무제한이 됨)과
 * 출석 플러스(매일 출석하면 AI 원가가 판매가보다 큼)는 신규 판매를 멈춘다. 이미 산 이용권은 만료일까지 그대로 쓴다.
 */
export const PASS_PRODUCTS = [
  { id: "unlimited-1d", kind: "unlimited", name: "무제한 이용권 1일", days: 1, price: 1900, highlight: false, onSale: false },
  { id: "unlimited-7d", kind: "unlimited", name: "무제한 이용권 7일", days: 7, price: 9900, highlight: true, onSale: false },
  { id: "unlimited-30d", kind: "unlimited", name: "무제한 이용권 30일", days: 30, price: 29000, highlight: false, onSale: false },
  { id: "checkin-plus-30", kind: "checkin_plus", name: "출석 플러스 30일", days: 30, price: 2900, highlight: true, onSale: false },
  { id: "memory-plus-30", kind: "memory_plus", name: "메모리+ 30일", days: 30, price: 4900, highlight: false, onSale: true },
] as const satisfies readonly { id: string; kind: PassKind; name: string; days: number; price: number; highlight: boolean; onSale: boolean }[];

export type PassProduct = (typeof PASS_PRODUCTS)[number];

export const PASS_KIND_INFO: Record<PassKind, { label: string; description: string }> = {
  unlimited: {
    label: "무제한 이용권",
    description: "스탠다드 등급 모델을 기간 동안 크라운 차감 없이 쓸 수 있어요. 프리미엄 모델과 추가 옵션(답변 길이 등)은 따로 차감돼요.",
  },
  checkin_plus: { label: "출석 플러스", description: "출석 체크할 때마다 보너스 크라운을 더 드려요." },
  memory_plus: { label: "메모리+", description: "세부기억을 켜서 오래된 대화까지 기억하게 할 수 있어요." },
};

export function findPassProduct(id: string) {
  return PASS_PRODUCTS.find((p) => p.id === id);
}

export async function activePasses(userId: string, now = new Date(), executor: Executor = db) {
  return executor
    .select()
    .from(userPasses)
    .where(and(eq(userPasses.userId, userId), gt(userPasses.expiresAt, now), isNull(userPasses.canceledAt), eq(userPasses.refundHeld, false)))
    .orderBy(desc(userPasses.expiresAt));
}

export async function hasActivePass(userId: string, kind: PassKind, now = new Date()) {
  const rows = await activePasses(userId, now);
  return rows.some((p) => p.kind === kind && p.startsAt <= now);
}

/** 패스를 지급한다. 같은 종류가 남아 있으면 그 만료 시각부터 이어서 시작한다. */
export async function grantPass(userId: string, productId: string, orderId: string | null, executor: Executor = db) {
  const product = findPassProduct(productId);
  if (!product) throw new Error("존재하지 않는 패스입니다");
  return executor.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const now = new Date();
    // 환불 보류 중인 기간도 예약해 둬야 취소 거절 시 이용권 기간이 겹치지 않는다.
    const [last] = await tx.select({ end: userPasses.expiresAt }).from(userPasses)
      .where(and(eq(userPasses.userId, userId), eq(userPasses.kind, product.kind), gt(userPasses.expiresAt, now), isNull(userPasses.canceledAt)))
      .orderBy(desc(userPasses.expiresAt)).limit(1);
    const startsAt = last?.end ?? now;
    const expiresAt = new Date(startsAt.getTime() + product.days * 86_400_000);
    const [row] = await tx.insert(userPasses).values({ userId, productId, kind: product.kind, orderId, startsAt, expiresAt }).returning();
    return row;
  });
}

/** 모델 등급과 보유 패스로 실제 차감액을 정한다. */
export function passCoversModel(tier: string, kinds: PassKind[]) {
  return tier === "standard" && kinds.includes("unlimited");
}
