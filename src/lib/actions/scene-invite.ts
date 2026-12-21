"use server";

import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { characters, user } from "@/db/schema";
import { REFERRAL_CODE_PATTERN, REFERRAL_COOKIE } from "@/components/store/referral-cookie";
import { notBlockedUser, notBlockedWork } from "@/lib/access/blocks";
import { submitReferralCode } from "@/lib/actions/rewards";
import { fail } from "@/lib/actions/result";
import { isSuspended } from "@/lib/moderation";
import { getCurrentUser } from "@/lib/session";
import { mayAcceptInvite } from "@/lib/queries/invite-eligibility";
import { ensureReferralCode } from "@/lib/queries/wallet";
import { listableWhere } from "@/lib/queries/characters";

/** 제작자가 공유할 때 명시적으로 초대를 추가한 경우에만 기존 초대 코드 발급을 요청한다. */
export async function prepareSceneInvite(work: string) {
  const viewer = await getCurrentUser();
  if (!viewer || isSuspended(viewer) || !z.uuid().safeParse(work).success) return false;
  const [origin] = await db.select({ id: characters.id }).from(characters)
    .where(and(eq(characters.id, work), eq(characters.creatorId, viewer.id), listableWhere(null)));
  if (!origin) return false;
  await ensureReferralCode(viewer.id);
  return true;
}

export async function pendingSceneInvite(characterId: string, viewerId: string) {
  const current = await getCurrentUser();
  if (!current || current.id !== viewerId || isSuspended(current) || !z.uuid().safeParse(characterId).success) return null;
  const code = (await cookies()).get(REFERRAL_COOKIE)?.value;
  if (!code || !REFERRAL_CODE_PATTERN.test(code)) return null;
  const [[work], [inviter]] = await Promise.all([
    db.select({ id: characters.id }).from(characters).where(and(
      eq(characters.id, characterId), listableWhere(null), notBlockedWork(current.id))),
    db.select({ id: user.id, name: user.name }).from(user)
      .where(and(eq(user.referralCode, code), notBlockedUser(current.id, user.id))),
  ]);
  if (!work || !inviter || !(await mayAcceptInvite(current.id, inviter.id))) return null;
  return { name: inviter.name, code };
}

export async function registerSceneInvite(characterId: string, viewerId: string, code: string) {
  const pending = await pendingSceneInvite(characterId, viewerId);
  if (!pending || pending.code !== code) return fail("초대 정보가 바뀌었어요. 새로고침 후 다시 확인해 주세요.");
  return submitReferralCode(pending.code);
}
