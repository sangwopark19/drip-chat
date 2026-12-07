"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { rateLimit } from "@/lib/rate-limit";
import { RefundError } from "@/lib/refund-policy";
import { cancelRefundRequest, createRefundRequest, dueLabel, previewRefundRequest, type RefundPreview } from "@/lib/refund-requests";
import { getCurrentUser } from "@/lib/session";

/*
 * 상점 결제 내역의 환불 신청 액션. 금액은 항상 서버가 다시 계산하고, 신청만 기록한다(카드 취소는 관리자 환불 관리에서).
 */

const NEED_LOGIN = "로그인이 필요합니다";
const orderId = z.string().min(1).max(100);

const requestSchema = z.object({
  orderId,
  crowns: z.number().int().nonnegative().max(2_147_483_647),
  expectedAmount: z.number().int().positive().max(2_147_483_647),
  reason: z.string().trim().max(200, "사유는 200자까지 입력할 수 있어요."),
});

function failure(error: unknown, scope: string) {
  if (error instanceof RefundError) return fail(error.message);
  console.error(`[refund-request:${scope}]`, error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
  return fail("요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.");
}

/** 신청 화면을 열 때: 이 결제의 남은 충전 크라운과 환불 조건 */
export async function previewRefund(id: string): Promise<ActionResult<RefundPreview>> {
  const current = await getCurrentUser();
  if (!current) return fail(NEED_LOGIN);
  const parsed = orderId.safeParse(id);
  if (!parsed.success) return fail("잘못된 요청입니다");
  try {
    return ok(await previewRefundRequest(current.id, parsed.data));
  } catch (error) {
    return failure(error, "preview");
  }
}

export async function requestRefund(input: z.input<typeof requestSchema>): Promise<ActionResult<{ due: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail(NEED_LOGIN);
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 요청입니다");
  if (!(await rateLimit(`refund-request:${current.id}`, 10, 3600))) return fail("환불 신청이 너무 많아요. 잠시 후 다시 시도해 주세요");
  try {
    const request = await createRefundRequest(current.id, parsed.data);
    refresh();
    return ok({ due: dueLabel(request.createdAt) });
  } catch (error) {
    return failure(error, "create");
  }
}

export async function cancelRefund(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail(NEED_LOGIN);
  if (!z.uuid().safeParse(id).success) return fail("잘못된 요청입니다");
  try {
    await cancelRefundRequest(current.id, id);
    refresh();
    return ok(undefined);
  } catch (error) {
    return failure(error, "cancel");
  }
}
