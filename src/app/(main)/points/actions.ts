"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { checkIns } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { CHARGE_PRODUCTS, CHECKIN_REWARD, MOCK_PAYMENTS_ENABLED, POINT_NAME } from "@/lib/config";
import { grantPoints, kstDay } from "@/lib/points";
import { getCurrentUser } from "@/lib/session";

/** 출석 체크: KST 하루 한 번. (user_id, day) 기본키로 중복 지급을 막는다. */
export async function checkIn(): Promise<ActionResult<{ balance: number; reward: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");

  const inserted = await db
    .insert(checkIns)
    .values({ userId: current.id, day: kstDay() })
    .onConflictDoNothing()
    .returning({ day: checkIns.day });
  if (inserted.length === 0) return fail("오늘은 이미 출석했어요");

  const balance = await grantPoints(current.id, CHECKIN_REWARD, "checkin", "출석 체크");
  refresh();
  return ok({ balance, reward: CHECKIN_REWARD });
}

/** 모의 충전: 실결제 연동 전 테스트용으로 상품 수량(+보너스)을 바로 적립한다. */
export async function chargeMock(productId: string): Promise<ActionResult<{ balance: number; amount: number }>> {
  if (!MOCK_PAYMENTS_ENABLED) return fail("현재 충전을 이용할 수 없어요");
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const product = CHARGE_PRODUCTS.find((p) => p.id === productId);
  if (!product) return fail("존재하지 않는 상품입니다");

  const amount = product.amount + product.bonus;
  const description =
    `모의 충전 ${product.amount.toLocaleString()}${POINT_NAME}` +
    (product.bonus > 0 ? ` (+보너스 ${product.bonus.toLocaleString()})` : "");
  const balance = await grantPoints(current.id, amount, "charge", description);
  refresh();
  return ok({ balance, amount });
}
