"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { POINT_NAME, STAR_EXCHANGE_POINT_DAYS, STAR_EXCHANGE_PRODUCTS, STAR_NAME } from "@/lib/config";
import { grantStars, InsufficientStarsError, spendStars } from "@/lib/creator";
import { PAYOUT_IDENTITY_REQUIRED } from "@/lib/identity/policy";
import { isSuspended } from "@/lib/moderation-options";
import { paymentProvider, realPaymentsOpen } from "@/lib/payments";
import { createPayoutRequest } from "@/lib/payout-requests";
import { grantPoints } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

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
 * 제작자 등급과 휴대폰 본인확인이 필요하며, 처리 중인 신청이 있으면 새로 신청할 수 없다.
 * 최소 PAYOUT_MIN_STARS(베타 제작자도 같음), 원천징수·실지급액을 신청 때 계산해 남긴다(lib/payouts.ts).
 */
export async function requestPayout(input: z.input<typeof payoutSchema>): Promise<ActionResult<{ stars: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 정지된 계정은 정산을 신청할 수 없어요");
  if (!current.identityVerified) return fail(PAYOUT_IDENTITY_REQUIRED);
  // 청구되지 않은 결제로 받은 드립이 후원·대화 수익을 거쳐 현금 정산으로 이어지지 않게 한다.
  if (paymentProvider() === "mock" || !realPaymentsOpen()) return fail("실결제가 열리기 전에는 정산을 신청할 수 없어요");
  const parsed = payoutSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");

  let outcome: ActionResult<{ stars: number }>;
  try {
    outcome = await createPayoutRequest(current.id, parsed.data.stars, parsed.data.note);
  } catch (err) {
    console.error("[requestPayout]", err);
    return fail("정산을 신청하지 못했어요. 신청 내역을 확인한 뒤 다시 시도해 주세요");
  }
  if (outcome.ok) refresh();
  return outcome;
}
