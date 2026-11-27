"use server";

import { z } from "zod";
import { registerBetaCreatorEmails } from "@/lib/beta-creator-crowns";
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
