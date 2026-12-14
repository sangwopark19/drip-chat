"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { claimEventReward } from "@/lib/event-rewards";
import { isSuspended } from "@/lib/moderation-options";
import { getCurrentUser } from "@/lib/session";
import { fail, ok } from "./result";

const input = z.object({ slug: z.string().min(1).max(80), choice: z.string().min(1).max(40) });

/** 이벤트 페이지의 '받기' 버튼. 로그인한 계정만 받는다 */
export async function receiveEventReward(slug: string, choice: string) {
  const me = await getCurrentUser();
  if (!me) return fail("로그인하고 받아 주세요.");
  if (isSuspended(me)) return fail("지금은 이 계정으로 받을 수 없어요.");
  const parsed = input.safeParse({ slug, choice });
  if (!parsed.success) return fail("받을 항목을 골라 주세요.");
  const result = await claimEventReward(me.id, parsed.data.slug, parsed.data.choice);
  switch (result) {
    case "granted":
    case "claimed":
      refresh();
      return ok(undefined);
    case "closed":
    case "full":
      refresh();
      return fail("신청이 마감됐어요.");
    case "unverified":
      return fail("이메일 인증을 마치면 받을 수 있어요.");
    case "unavailable":
      return fail("지금은 이 계정으로 받을 수 없어요. 피드백함으로 문의해 주세요.");
    case "invalid":
      return fail("받을 항목을 골라 주세요.");
  }
}
