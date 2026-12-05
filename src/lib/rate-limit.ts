import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import type { Executor } from "@/lib/points";

/**
 * 고정 창 요청 제한. 서버리스에서도 인스턴스 간에 공유되도록 DB 카운터를 쓴다.
 * amount만큼 더한 합계가 limit 이하면 true. 창이 끝났으면 amount부터 다시 센다.
 * 거절돼도 더한 값은 남으므로, 거절된 몫까지 되돌려야 하면 releaseRateLimit을 부른다.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number, amount = 1, executor: Executor = db) {
  return (await rateLimitUsage(key, windowSeconds, amount, executor)) <= limit;
}

/** rateLimit과 같이 amount를 더하고, 더한 뒤의 합계를 돌려준다 (남은 몫을 알려 줄 때) */
export async function rateLimitUsage(key: string, windowSeconds: number, amount = 1, executor: Executor = db) {
  const resetAt = new Date(Date.now() + windowSeconds * 1000);
  const [row] = await executor
    .insert(rateLimits)
    .values({ key, count: amount, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} <= now() then ${amount} else ${rateLimits.count} + ${amount} end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= now() then ${resetAt.toISOString()}::timestamptz else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ count: rateLimits.count });
  return row?.count ?? 0;
}

/** 실패했거나 거절된 작업이 센 몫을 돌려준다. */
export async function releaseRateLimit(key: string, amount = 1) {
  if (amount <= 0) return;
  await db
    .update(rateLimits)
    .set({ count: sql`greatest(${rateLimits.count} - ${amount}, 0)` })
    .where(and(eq(rateLimits.key, key), gt(rateLimits.resetAt, sql`now()`)));
}

/** 오래된 카운터 정리 (cron) */
export async function pruneRateLimits() {
  await db.delete(rateLimits).where(sql`${rateLimits.resetAt} < now() - interval '1 day'`);
}

/** 차감 없이 보조 모델을 쓰는 기능별 사용자 요청 한도 [횟수, 초] */
const AI_LIMITS = {
  generate: [30, 3600],
  suggest: [60, 3600],
  summarize: [20, 3600],
  memory: [60, 3600],
  review: [20, 86_400],
  upload: [120, 3600],
} as const;

export type AiFeature = keyof typeof AI_LIMITS;

/** 무료 보조 기능 요청 한도 확인. 허용되면 true */
export function allowFeature(userId: string, feature: AiFeature) {
  const [limit, windowSeconds] = AI_LIMITS[feature];
  return rateLimit(`feature:${feature}:${userId}`, limit, windowSeconds);
}
