"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { payoutRequests, user } from "@/db/schema";
import { POINT_NAME, STAR_EXCHANGE_POINT_DAYS, STAR_EXCHANGE_PRODUCTS, STAR_NAME } from "@/lib/config";
import { grantStars, InsufficientStarsError, spendStars } from "@/lib/creator";
import { grantPoints } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";
import { isSuspended } from "@/lib/moderation-options";
import { paymentProvider } from "@/lib/payments";
import { payoutMinimum, payoutWithholding } from "@/lib/payouts";

/** 플로린샵: 플로린을 보너스 크라운으로 1:1 교환한다(유효기간 STAR_EXCHANGE_POINT_DAYS일) */
export async function exchangeStars(productId: string): Promise<ActionResult<{ stars: number; points: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 정지된 계정이에요");
  const product = STAR_EXCHANGE_PRODUCTS.find((p) => p.id === productId);
  if (!product) return fail("교환 상품을 찾을 수 없어요");
  if (!(await rateLimit(`star-exchange:${current.id}`, 1, 5))) return fail("잠시 후 다시 시도해 주세요");

  let stars: number;
  try {
    stars = await spendStars(current.id, product.stars, "exchange", `플로린샵 ${product.drip.toLocaleString()}${POINT_NAME} 교환`);
  } catch (err) {
    if (err instanceof InsufficientStarsError) return fail(`${STAR_NAME}이 부족해요`);
    throw err;
  }
  try {
    const points = await grantPoints(current.id, product.drip, "exchange", `${STAR_NAME} ${product.stars.toLocaleString()} 교환`, {
      kind: "bonus",
      expiresInDays: STAR_EXCHANGE_POINT_DAYS,
    });
    refresh();
    return ok({ stars, points });
  } catch (err) {
    console.error("[exchangeStars]", err);
    await grantStars(current.id, product.stars, "refund", "플로린샵 교환 실패 환급");
    return fail(`교환하지 못했어요. 차감된 ${STAR_NAME}은 돌려드렸어요`);
  }
}

const payoutSchema = z.object({
  stars: z.number().int(`${STAR_NAME}은 정수로 입력해 주세요`).min(1, `${STAR_NAME}을 입력해 주세요`),
  note: z.string().trim().max(200, "메모는 200자까지 쓸 수 있어요").default(""),
});

/**
 * 정산(현금화) 신청. 신청하면 스타가 바로 차감되고, 운영자가 반려하면 다시 돌려준다.
 * 크리에이터 등급이 있어야 하고, 처리 중인 신청이 있으면 새로 신청할 수 없다.
 * 최소 PAYOUT_MIN_STARS(활동 중인 파운딩 크리에이터는 면제), 원천징수·실지급액을 신청 때 계산해 남긴다(lib/payouts.ts).
 */
export async function requestPayout(input: z.input<typeof payoutSchema>): Promise<ActionResult<{ stars: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 정지된 계정은 정산을 신청할 수 없어요");
  // 모의 결제로 받은 드립이 후원을 거쳐 현금 정산으로 이어지지 않게 한다.
  if (paymentProvider() === "mock") return fail("모의 결제 환경에서는 정산을 신청할 수 없어요");
  const parsed = payoutSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");

  const [me] = await db
    .select({ grade: user.creatorGrade, stars: user.stars, founding: user.foundingStatus })
    .from(user)
    .where(eq(user.id, current.id));
  if (!me || me.grade === "none") return fail("크리에이터 등급을 받은 뒤 정산을 신청할 수 있어요");
  const minimum = payoutMinimum(me.founding === "active");
  if (parsed.data.stars < minimum) return fail(`${minimum.toLocaleString()}${STAR_NAME}부터 정산을 신청할 수 있어요`);
  if (me.stars < parsed.data.stars) return fail(`보유 ${STAR_NAME}보다 많이 신청할 수 없어요`);
  const [pending] = await db
    .select({ id: payoutRequests.id })
    .from(payoutRequests)
    .where(and(eq(payoutRequests.userId, current.id), eq(payoutRequests.status, "requested")))
    .limit(1);
  if (pending) return fail("처리 중인 정산 신청이 있어요. 처리된 뒤 다시 신청해 주세요");
  if (!(await rateLimit(`payout:${current.id}`, 1, 10))) return fail("잠시 후 다시 시도해 주세요");

  let stars: number;
  try {
    stars = await spendStars(current.id, parsed.data.stars, "payout", `정산 신청 ${parsed.data.stars.toLocaleString()}${STAR_NAME}`);
  } catch (err) {
    if (err instanceof InsufficientStarsError) return fail(`${STAR_NAME}이 부족해요`);
    throw err;
  }
  try {
    const { total, net } = payoutWithholding(parsed.data.stars);
    await db.insert(payoutRequests).values({ userId: current.id, stars: parsed.data.stars, withholding: total, net, note: parsed.data.note });
  } catch (err) {
    console.error("[requestPayout]", err);
    await grantStars(current.id, parsed.data.stars, "refund", "정산 신청 실패 환급");
    return fail(`신청하지 못했어요. 차감된 ${STAR_NAME}은 돌려드렸어요`);
  }
  refresh();
  return ok({ stars });
}
