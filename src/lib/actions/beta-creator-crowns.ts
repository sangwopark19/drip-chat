"use server";

import { z } from "zod";
import { refresh } from "next/cache";
import { correctBetaCreatorEmail, redeemBetaCreatorLink, registerBetaCreatorEmails, sendBetaCreatorLink } from "@/lib/beta-creator-crowns";
import { getCurrentUser } from "@/lib/session";
import { isSuspended } from "@/lib/moderation";
import { mailEnabled } from "@/lib/mail";
import { BULK_GRANT_MAX, parseRecipients } from "@/lib/bulk-recipients";
import { currentAdmin, logAdminAction, NOT_ADMIN } from "./admin-guard";
import { fail, ok } from "./result";

export async function addBetaCreatorEmails(input: string) {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (typeof input !== "string" || input.length > 100_000) return fail("입력한 이메일 목록을 확인해 주세요.");
  const { emails, ids } = parseRecipients(input);
  if (ids.length || !z.array(z.email()).min(1).max(BULK_GRANT_MAX).safeParse(emails).success)
    return fail(`올바른 이메일을 한 번에 ${BULK_GRANT_MAX.toLocaleString()}개까지 입력해 주세요.`);
  const result = await registerBetaCreatorEmails(emails);
  await logAdminAction(admin, "user", "bulk", "beta_creator_enroll", `선정 이메일 ${result.total}개 · 지급 완료 ${result.complete}개`);
  return ok(result);
}

export async function correctBetaCreatorAddress(previous: string, corrected: string) {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const addresses = z.tuple([z.string().trim().email(), z.string().trim().email()]).safeParse([previous, corrected]);
  if (!addresses.success) return fail("이전 주소와 확인한 새 주소를 입력해 주세요.");
  if (!await correctBetaCreatorEmail(...addresses.data)) return fail("미지급으로 등록된 이전 주소와 새로 등록할 주소를 확인해 주세요.");
  await logAdminAction(admin, "user", "bulk", "beta_creator_correct", "신청자에게 확인한 미지급 선정 주소 1개 정정");
  return ok(undefined);
}

export async function requestBetaCreatorLink(address: string) {
  const me = await getCurrentUser();
  if (!me || isSuspended(me)) return fail("지원금을 받을 계정으로 로그인해 주세요.");
  const email = z.string().trim().email().max(254).safeParse(address);
  if (!email.success) return fail("신청서에 입력한 이메일을 확인해 주세요.");
  if (!mailEnabled() && process.env.NODE_ENV === "production") return fail("현재 수령 메일을 보낼 수 없어요. 피드백함으로 문의해 주세요.");
  const result = await sendBetaCreatorLink(me.id, email.data.toLowerCase());
  if (result === "limited") return fail("메일을 여러 차례 요청했어요. 한 시간 뒤에 다시 시도해 주세요.");
  if (result === "delivery-failed") return fail("메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
  return ok(undefined);
}

export async function receiveBetaCreatorCrowns(token: string) {
  const me = await getCurrentUser();
  if (!me || isSuspended(me)) return fail("링크를 요청한 계정으로 로그인해 주세요.");
  if (typeof token !== "string" || !await redeemBetaCreatorLink(me.id, token)) {
    return fail("이 계정에서 받을 수 있는 링크인지 확인해 주세요. 만료되었거나 사용한 경우 새 링크를 요청해 주세요.");
  }
  refresh();
  return ok(undefined);
}
