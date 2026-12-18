"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { checkBadges } from "@/lib/badges";
import { DONATION_MAX, DONATION_MESSAGE_MAX, DONATION_MIN, POINT_NAME } from "@/lib/config";
import { isSuspended } from "@/lib/moderation";
import { getWallet, InsufficientPointsError } from "@/lib/points";
import { donateOnce, DonationError } from "@/lib/store/donations";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

/** 후원 다이얼로그를 열 때 쓰는 유료 드립 잔액 */
export async function donationWallet(): Promise<ActionResult<{ paid: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const wallet = await getWallet(current.id);
  return ok({ paid: wallet.paid });
}

const donateSchema = z.object({
  commandId: z.uuid().optional(),
  toUserId: z.string().min(1).max(64),
  characterId: z.string().uuid().optional(),
  amount: z
    .number()
    .int("후원 금액은 정수로 입력해 주세요")
    .min(DONATION_MIN, `${DONATION_MIN.toLocaleString()}${POINT_NAME}부터 후원할 수 있어요`)
    .max(DONATION_MAX, `한 번에 ${DONATION_MAX.toLocaleString()}${POINT_NAME}까지 후원할 수 있어요`),
  message: z
    .string()
    .trim()
    .max(DONATION_MESSAGE_MAX, `응원 메시지는 ${DONATION_MESSAGE_MAX}자까지 쓸 수 있어요`)
    .default(""),
});

/**
 * 후원: 충전한(유료) 드립만 쓴다. 제작자에게는 수수료를 뗀 스타가 적립된다.
 * 캐릭터에서 후원하면 응원 메시지가 그 캐릭터의 댓글로 남는다. 후원은 환불되지 않는다.
 */
export async function donate(input: z.input<typeof donateSchema>): Promise<ActionResult<{ balance: number; paid: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정은 후원할 수 없어요");
  const parsed = donateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { toUserId, characterId, amount, message, commandId } = parsed.data;
  try {
    const result = await donateOnce({
      from: current.id, to: toUserId, workId: characterId, amount, message, commandId: commandId ?? randomUUID(),
    });
    if (!result.duplicate) after(async () => { await checkBadges(current.id, "donation"); });
    refresh();
    return ok({ balance: result.balance, paid: (await getWallet(current.id)).paid });
  } catch (err) {
    if (err instanceof InsufficientPointsError) {
      return fail(`충전한 ${POINT_NAME}이 부족해요 (보유 ${err.balance.toLocaleString()}${POINT_NAME}). 보너스 ${POINT_NAME}으로는 후원할 수 없어요`);
    }
    if (err instanceof DonationError) return fail(err.message === "key_conflict" ? "후원 내용을 다시 확인해 주세요" : err.message);
    // COMMIT 응답이 사라졌을 수 있다. 같은 명령 키로 기존 결과를 재조회한다.
    return fail("처리 결과를 확인하지 못했어요. 같은 내용으로 다시 시도해 주세요");
  }
}
