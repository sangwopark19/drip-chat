"use server";

import { z } from "zod";
import type { ProviderForm } from "@/lib/identity/types";
import { IDENTITY_DEFAULT_RETURN, startIdentityVerification } from "@/lib/identity/verify";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

const startSchema = z.object({ returnTo: z.string().max(500).optional() });

/**
 * 성인 인증용 휴대폰 본인확인을 시작한다. 돌려준 폼을 브라우저가 업체 본인확인 창으로 보낸다.
 * 결과는 업체가 /api/identity/callback/<업체>로 돌려보낸다.
 */
export async function startAdultVerification(input: z.input<typeof startSchema>): Promise<ActionResult<ProviderForm>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 요청입니다");
  if (!(await rateLimit(`identity-start:${current.id}`, 5, 3600))) return fail("본인확인 요청이 너무 잦아요. 잠시 후 다시 시도해 주세요");
  const started = await startIdentityVerification(current, parsed.data.returnTo ?? IDENTITY_DEFAULT_RETURN);
  return started.ok ? ok(started.form) : fail(started.error);
}
