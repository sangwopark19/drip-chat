"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { OrderRefund } from "@/db/schema";
import { FirstPayError } from "@/lib/firstpay";
import { reconcileOrderRefund, submitOrderRefund } from "@/lib/order-refunds";
import { RefundError } from "@/lib/refund-policy";
import { rejectRefundRequest } from "@/lib/refund-requests";
import { currentAdmin, firstIssue, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

const value = z.number().int().nonnegative().max(2_147_483_647);
const submitSchema = z.object({
  id: z.uuid(),
  orderId: z.string().min(1).max(100),
  mode: z.enum(["withdrawal", "service_error", "expired"]),
  previousAmount: value,
  expected: z.object({ amount: value.positive(), fee: value, crowns: value, bonus: value }),
  reason: z.string().trim().min(1, "환불 사유를 입력하세요.").max(80, "사유는 80자까지 입력할 수 있어요."),
  unusedPassConfirmed: z.boolean(),
  external: z.boolean(),
  manualConfirmed: z.boolean().default(false),
});

const reconcileSchema = z.object({
  id: z.uuid(),
  decision: z.enum(["check", "release", "manual_complete", "manual_release"]),
  note: z.string().trim().max(200, "메모는 200자까지 입력할 수 있어요.").default(""),
});

type Outcome = { status: OrderRefund["status"]; message: string };
async function run(action: () => Promise<OrderRefund>): Promise<ActionResult<Outcome>> {
  let refund;
  try {
    refund = await action();
  } catch (error) {
    if (error instanceof RefundError || error instanceof FirstPayError) return fail(error.message);
    console.error("[admin:refund]", error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
    return fail("처리 결과를 확인하지 못했어요. 주문을 새로고침해 환불 내역을 확인하세요.");
  }
  refresh();
  return ok({ status: refund.status, message: refund.result ?? "결제사 결과를 확인해 주세요." });
}

export async function submitAdminRefund(input: z.input<typeof submitSchema>) {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  return run(() => submitOrderRefund(parsed.data, admin.id));
}

export async function checkAdminRefund(input: z.input<typeof reconcileSchema>) {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = reconcileSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, decision, note } = parsed.data;
  return run(() => reconcileOrderRefund(id, admin.id, decision, note));
}

const rejectSchema = z.object({
  id: z.uuid(),
  reply: z.string().trim().min(1, "반려 사유를 입력하세요.").max(200, "사유는 200자까지 입력할 수 있어요."),
});

/** 회원이 앱에서 낸 환불 신청을 반려한다. 사유는 회원에게 알림으로 전달된다. */
export async function rejectAdminRefundRequest(input: z.input<typeof rejectSchema>): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = rejectSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  try {
    await rejectRefundRequest(admin.id, parsed.data.id, parsed.data.reply);
  } catch (error) {
    if (error instanceof RefundError) return fail(error.message);
    console.error("[admin:refund-request]", error instanceof Error ? `${error.name}: ${error.message}` : "unknown error");
    return fail("반려하지 못했어요. 주문을 새로고침해 신청 상태를 확인하세요.");
  }
  refresh();
  return ok(undefined);
}
