"use server";

import { refresh } from "next/cache";
import { db } from "@/db";
import { adminActions } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { PAID_POINT_CLAIM_YEARS, POINT_NAME } from "@/lib/config";
import { notify } from "@/lib/notifications";
import { extendPaidLots } from "@/lib/paid-crowns";
import { expiryDayLabel, PAID_EXPIRY_NOTICE_DAYS } from "@/lib/paid-expiry";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";

/**
 * 회원이 상점에서 충전 크라운 유효기간을 직접 1년 늘린다.
 * 약관은 '끝나기 전에 이메일로 요청하면 1년씩 연장'을 약속한다. 이 버튼은 그 요청을 대신하는 추가 편의라,
 * 끝나기 PAID_EXPIRY_NOTICE_DAYS일 전(안내를 받는 때)부터 쓸 수 있고 그 전의 연장은 이메일 요청을 운영자가 처리한다.
 * 누가 언제 늘렸는지는 운영 기록(admin_actions)에 회원 본인을 행위자로 남긴다.
 */
export async function extendMyPaidCrowns(): Promise<ActionResult<{ amount: number; until: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!(await rateLimit(`paid-extend:${current.id}`, 10, 600))) return fail("요청이 너무 많아요. 잠시 후 다시 시도해 주세요");
  let done;
  try {
    done = await db.transaction(async (tx) => {
      const extended = await extendPaidLots(current.id, { noticeWindowOnly: true }, tx);
      if (extended.length) {
        await tx.insert(adminActions).values({
          adminId: current.id,
          targetType: "user",
          targetId: current.id,
          action: "paid_expiry_extend_self",
          note: extended.map((e) => `${e.id.slice(0, 8)} ${e.amount.toLocaleString("ko-KR")}개 ${expiryDayLabel(e.from)} → ${expiryDayLabel(e.to)}`).join(" · ").slice(0, 500),
        });
      }
      return extended;
    });
  } catch (err) {
    console.error("[store:paid-extend]", err);
    return fail("유효기간을 연장하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
  if (!done.length) {
    return fail(
      `지금 연장할 수 있는 충전 ${POINT_NAME}이 없어요. 유효기간이 끝나기 ${PAID_EXPIRY_NOTICE_DAYS}일 전부터 연장할 수 있고, 충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년을 넘겨서는 늘릴 수 없어요.`,
    );
  }
  const amount = done.reduce((sum, e) => sum + e.amount, 0);
  // 여러 묶음을 늘렸으면 가장 먼저 끝나는 날을 알려 준다.
  const until = expiryDayLabel(done.reduce((a, b) => (a.to <= b.to ? a : b)).to);
  await notify(current.id, {
    type: "system",
    title: `충전 ${POINT_NAME} ${amount.toLocaleString("ko-KR")}개의 유효기간을 연장했어요`,
    body: `${until}까지 쓸 수 있어요.`,
    href: "/store#paid-validity",
  });
  refresh();
  return ok({ amount, until });
}
