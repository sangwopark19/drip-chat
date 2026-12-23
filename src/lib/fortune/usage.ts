import "server-only";
import { and, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { fortuneDailyTotals, rateLimits } from "@/db/schema";
import { rateLimit, rateLimitUsage, releaseRateLimit } from "@/lib/rate-limit";
import { FORTUNE_KINDS, fortuneLimits, type FortuneKind } from "./shared";

/*
 * 횟수 제한과 일별 합계. 횟수는 요청 제한 카운터(rate_limits)를 함께 쓰고, 누구인지는 해시로만 구분한다.
 * 무엇을 넣었는지와 어떤 결과가 나왔는지는 남기지 않는다.
 */
export type FortuneViewer = { owner: string; member: boolean };
const DAY = 86_400;

const viewKey = (kind: FortuneKind, day: string, owner: string) => `fortune:view:${kind}:${day}:${owner}`;
const turnKey = (id: string) => `fortune:turn:${id}`;

async function usedCounts(keys: string[]) {
  const rows = await db.select().from(rateLimits).where(and(inArray(rateLimits.key, keys), gt(rateLimits.resetAt, sql`now()`)));
  return new Map(rows.map((row) => [row.key, row.count]));
}

/** 오늘 운세마다 몇 번 더 볼 수 있는지 */
export async function viewsLeft({ owner, member }: FortuneViewer, day: string): Promise<Record<FortuneKind, number>> {
  const used = await usedCounts(FORTUNE_KINDS.map((kind) => viewKey(kind, day, owner)));
  const { views } = fortuneLimits(member);
  const left = (kind: FortuneKind) => Math.max(0, views - (used.get(viewKey(kind, day, owner)) ?? 0));
  return { saju: left("saju"), star: left("star"), tarot: left("tarot") };
}

/** 결과 보기 한 번을 쓴다. 오늘 몫을 다 썼으면 false */
export function takeView(kind: FortuneKind, { owner, member }: FortuneViewer, day: string) {
  return rateLimit(viewKey(kind, day, owner), fortuneLimits(member).views, DAY);
}

export async function turnsUsed(id: string) {
  return (await usedCounts([turnKey(id)])).get(turnKey(id)) ?? 0;
}

/** 질문 한 번을 쓰고, 이것까지 몇 번째인지 돌려준다. 이미 다 썼으면 null */
export async function takeTurn(id: string, member: boolean) {
  const used = await rateLimitUsage(turnKey(id), DAY);
  if (used <= fortuneLimits(member).turns) return used;
  await releaseRateLimit(turnKey(id));
  return null;
}
/** 답을 받지 못한 질문은 세지 않는다. */
export const returnTurn = (id: string) => releaseRateLimit(turnKey(id));

/** 개인 식별값 없는 일별 합계. 방문 분석은 쿠키를 모두 허용한 방문만 세므로 전체 규모는 이 값으로 맞춘다. */
export async function countDaily(day: string, kind: FortuneKind, member: boolean, column: "views" | "turns" | "saves") {
  await db.insert(fortuneDailyTotals).values({ day, kind, member, [column]: 1 }).onConflictDoUpdate({
    target: [fortuneDailyTotals.day, fortuneDailyTotals.kind, fortuneDailyTotals.member],
    set: { [column]: sql`${fortuneDailyTotals[column]} + 1` },
  });
}
