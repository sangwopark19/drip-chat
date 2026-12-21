import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { socialCallbackCounts as counts } from "@/db/schema";
import { kstDay } from "@/lib/points";
import type { callbackOutcome } from "@/lib/social-callback";
import { parseUserAgent } from "./user-agent";

/** 기존 서버 진단 로그와 같은 단위다. 브라우저 원문, 주소, 인증값, 계정은 보관하지 않는다. */
export async function countSocialReturn(
  result: NonNullable<ReturnType<typeof callbackOutcome>>, agent: string | null, now = new Date(),
) {
  const { bot, device } = parseUserAgent(agent);
  if (bot) return;
  await db.insert(counts).values({ day: kstDay(now), ...result, device }).onConflictDoUpdate({
    target: [counts.day, counts.provider, counts.device, counts.outcome],
    set: { total: sql`${counts.total} + 1` },
  });
}
