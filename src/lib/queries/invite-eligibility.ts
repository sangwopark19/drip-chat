import "server-only";
import { and, eq, gte, or } from "drizzle-orm";
import { REFERRAL_ENTRY_DAYS } from "@/components/store/referral-cookie";
import { db } from "@/db";
import { referrals, user } from "@/db/schema";

/** 담기·등록 버튼의 사전 확인. 최종 자격과 동시 등록은 submitReferralCode가 다시 검사한다. */
export async function mayAcceptInvite(viewer: string, inviter: string, now = Date.now()) {
  if (viewer === inviter) return false;
  const cutoff = new Date(now - REFERRAL_ENTRY_DAYS * 86_400_000);
  const [[account], [existing]] = await Promise.all([
    db.select({ id: user.id }).from(user).where(and(eq(user.id, viewer), gte(user.createdAt, cutoff))),
    db.select({ id: referrals.refereeId }).from(referrals).where(or(
      eq(referrals.refereeId, viewer),
      and(eq(referrals.refereeId, inviter), eq(referrals.referrerId, viewer)),
    )).limit(1),
  ]);
  return !!account && !existing;
}
