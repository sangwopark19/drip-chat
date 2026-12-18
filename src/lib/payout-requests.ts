import "server-only";
import { and, eq, exists, isNull } from "drizzle-orm";
import { db } from "@/db";
import { payoutAllocations, payoutRequests, user } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { PAYOUT_MIN_STARS, STAR_NAME } from "@/lib/config";
import { grantStars, spendStars } from "@/lib/creator";
import { PAYOUT_IDENTITY_REQUIRED } from "@/lib/identity/policy";
import { identityVerifiedSql } from "@/lib/identity/sql";
import { isSuspended } from "@/lib/moderation-options";
import { payoutWithholding } from "@/lib/payouts";
import { allocatePayout } from "@/lib/store/earnings";
import type { Executor } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";

/** 서버 액션에서 실결제 여부와 입력을 검사한 뒤 호출한다. 본인확인부터 차감·신청까지 같은 회원 행을 잠근다. */
export async function createPayoutRequest(userId: string, amount: number, note: string, executor: Executor = db, requestId?: string): Promise<ActionResult<{ stars: number }>> {
  return executor.transaction(async (tx) => {
    const [me] = await tx
      .select({
        identityVerified: identityVerifiedSql,
        grade: user.creatorGrade,
        stars: user.stars,
        suspendedUntil: user.suspendedUntil,
        deletionRequestedAt: user.deletionRequestedAt,
      })
      .from(user)
      .where(eq(user.id, userId))
      .for("update");
    if (!me || me.deletionRequestedAt) return fail("로그인이 필요합니다");
    if (!me.identityVerified) return fail(PAYOUT_IDENTITY_REQUIRED);
    if (isSuspended(me)) return fail("이용이 정지된 계정은 정산을 신청할 수 없어요");
    if (me.grade === "none") return fail("제작자 등급을 받은 뒤 정산을 신청할 수 있어요");
    if (amount < PAYOUT_MIN_STARS) return fail(`${PAYOUT_MIN_STARS.toLocaleString()}${STAR_NAME}부터 정산을 신청할 수 있어요`);
    if (me.stars < amount) return fail(`보유 ${STAR_NAME}보다 많이 신청할 수 없어요`);
    const [pending] = await tx
      .select({ id: payoutRequests.id })
      .from(payoutRequests)
      .where(and(eq(payoutRequests.userId, userId), eq(payoutRequests.status, "requested")))
      .limit(1);
    if (pending) return fail("처리 중인 정산 신청이 있어요. 처리된 뒤 다시 신청해 주세요");
    if (!(await rateLimit(`payout:${userId}`, 1, 10, 1, tx))) return fail("잠시 후 다시 시도해 주세요");

    const stars = await spendStars(userId, amount, "payout", `정산 신청 ${amount.toLocaleString()}${STAR_NAME}`, tx);
    const { total, net } = payoutWithholding(amount);
    const [payout] = await tx.insert(payoutRequests).values({ id: requestId, userId, stars: amount, withholding: total, net, note })
      .returning({ id: payoutRequests.id });
    await allocatePayout(tx, userId, payout.id, amount, me.stars);
    return ok({ stars });
  });
}

/** 기존 대기 신청도 실제 지급 처리 시점에 다시 확인한다. 반려와 환급은 미인증이어도 가능하다. */
export async function recordPayoutDecision({ id, decision, adminNote }: { id: string; decision: "paid" | "rejected"; adminNote: string }) {
  return db.transaction(async (tx) => {
    const [owner] = await tx.select({ userId: payoutRequests.userId }).from(payoutRequests).where(eq(payoutRequests.id, id));
    if (owner?.userId) await tx.select({ id: user.id }).from(user).where(eq(user.id, owner.userId)).for("update");
    const verified = tx.select({ id: user.id }).from(user).where(and(eq(user.id, payoutRequests.userId), identityVerifiedSql)).for("share");
    const [row] = await tx
      .update(payoutRequests)
      .set({ status: decision, adminNote, processedAt: new Date() })
      .where(and(eq(payoutRequests.id, id), eq(payoutRequests.status, "requested"), decision === "paid" ? exists(verified) : undefined))
      .returning({ userId: payoutRequests.userId, stars: payoutRequests.stars, net: payoutRequests.net });
    if (row?.userId && decision === "rejected") {
      await tx.update(payoutAllocations).set({ releasedAt: new Date() })
        .where(and(eq(payoutAllocations.payout, id), isNull(payoutAllocations.releasedAt)));
      await grantStars(row.userId, row.stars, "refund", `정산 신청 반려 환급: ${adminNote}`, null, tx);
    }
    return row;
  });
}
