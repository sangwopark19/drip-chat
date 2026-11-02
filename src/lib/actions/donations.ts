"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { characters, comments, donations, user } from "@/db/schema";
import { checkBadges } from "@/lib/badges";
import { DONATION_MAX, DONATION_MESSAGE_MAX, DONATION_MIN, POINT_NAME } from "@/lib/config";
import { donationRate, grantStars } from "@/lib/creator";
import { withJosa } from "@/lib/josa";
import { isBlockedBetween, isSuspended } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { getWallet, InsufficientPointsError, refundPoints, spendPoints } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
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
 * 후원: 충전한(유료) 드립만 쓴다. 크리에이터에게는 수수료를 뗀 스타가 적립된다.
 * 캐릭터에서 후원하면 응원 메시지가 그 캐릭터의 댓글로 남는다. 후원은 환불되지 않는다.
 */
export async function donate(input: z.input<typeof donateSchema>): Promise<ActionResult<{ balance: number; paid: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정은 후원할 수 없어요");
  const parsed = donateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { toUserId, characterId, amount, message } = parsed.data;
  if (toUserId === current.id) return fail("자기 자신에게는 후원할 수 없어요");

  const [target] = await db.select({ id: user.id, name: user.name, grade: user.creatorGrade }).from(user).where(eq(user.id, toUserId));
  if (!target) return fail("탈퇴했거나 찾을 수 없는 크리에이터예요");

  let character: { id: string; name: string } | null = null;
  if (characterId) {
    const [row] = await db
      .select({ id: characters.id, name: characters.name, creatorId: characters.creatorId, status: characters.status, moderation: characters.moderation })
      .from(characters)
      .where(eq(characters.id, characterId));
    if (!row || row.creatorId !== toUserId || row.status !== "published") return fail("후원할 캐릭터를 찾을 수 없어요");
    if (row.moderation === "violated") return fail("운영 정책에 따라 후원할 수 없는 캐릭터예요");
    character = { id: row.id, name: row.name };
  }
  if (await isBlockedBetween(current.id, toUserId)) return fail("차단 관계인 크리에이터에게는 후원할 수 없어요");
  if (!(await rateLimit(`donation:${current.id}`, 1, 10))) return fail("후원은 10초에 한 번만 할 수 있어요. 잠시 후 다시 시도해 주세요");

  const label = character ? `'${character.name}' 후원` : `${target.name}님 후원`;
  let spent;
  try {
    spent = await spendPoints(current.id, amount, "donation", label, { cashOnly: true });
  } catch (err) {
    if (err instanceof InsufficientPointsError) {
      return fail(`충전한 ${POINT_NAME}이 부족해요 (보유 ${err.balance.toLocaleString()}${POINT_NAME}). 보너스 ${POINT_NAME}으로는 후원할 수 없어요`);
    }
    throw err;
  }

  const stars = Math.floor(amount * donationRate(target.grade));
  try {
    await db.transaction(async (tx) => {
      await tx.insert(donations).values({
        fromUserId: current.id,
        toUserId,
        characterId: character?.id ?? null,
        amount,
        stars,
        message,
      });
      if (character) {
        await tx.insert(comments).values({
          characterId: character.id,
          userId: current.id,
          content: message || "이 캐릭터를 응원해요!",
          donationAmount: amount,
        });
        await tx
          .update(characters)
          .set({ commentCount: sql`${characters.commentCount} + 1` })
          .where(eq(characters.id, character.id));
      }
    });
  } catch (err) {
    console.error("[donate]", err);
    await refundPoints(current.id, spent, "후원 처리 실패 환불");
    return fail("후원을 처리하지 못했어요. 차감된 크라운은 돌려드렸어요");
  }

  try {
    await grantStars(toUserId, stars, "donation", `${current.name}님의 ${character ? `'${character.name}' ` : ""}후원`, character?.id);
  } catch (err) {
    // 후원 기록은 남았으므로 운영자가 donations 기준으로 스타를 보정할 수 있다.
    console.error("[donate] grantStars", err);
  }

  after(async () => {
    await notify(toUserId, {
      type: "donation",
      title: `${current.name}님이 ${amount.toLocaleString()}${POINT_NAME}을 후원했어요`,
      body: message || (character ? `${withJosa(`'${character.name}'`, "을")} 응원해요` : "크리에이터님을 응원해요"),
      href: "/me/donations",
      imageUrl: current.image,
    });
    await checkBadges(current.id, "donation");
  });
  refresh();
  return ok({ balance: spent.balance, paid: (await getWallet(current.id)).paid });
}
