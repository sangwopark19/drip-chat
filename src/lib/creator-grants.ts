import "server-only";
import { and, count, eq, gte, inArray, lt, lte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, creatorGrants, pointTransactions } from "@/db/schema";
import { STAR_NAME } from "@/lib/config";
import { grantStars } from "@/lib/creator";
import { notify } from "@/lib/notifications";
import { kstDay } from "@/lib/points";
import { getSettings } from "@/lib/settings";

/*
 * 첫 공개 지원금(정책안 v2.8 회의 질문 8-3·8-4, 크리에이터 혜택 5.1·5.2). 운영 설정 기간(firstPublishGrantFrom~Until)에 처음 공개한 전체 공개 캐릭터만.
 * - 첫 공개: 공개 후 14일 안에 다른 이용자의 유료 대화 300회(환불된 대화 제외)·고유 이용자 10명 → 단독 공개 5만, 일반 2만 스타. 크리에이터 1명당 3작품까지.
 * - 성과: 공개 후 60일 안 유료 드립 사용 50만 → 5만, 150만 → 15만(앞 단계에 준 몫을 뺀 나머지). 첫 공개 지원금을 받은 작품만.
 * - 분기(KST) 지급 합계가 상한(2,000만 스타)을 넘으면 그 분기는 더 주지 않는다(조기 마감).
 * 일일 cron이 하루 한 번 부른다. (character_id, kind) 기본키로 같은 지급을 두 번 하지 않는다.
 */

export const FIRST_PUBLISH_GRANT = { exclusive: 50_000, general: 20_000 } as const;
export const FIRST_PUBLISH_RULE = { days: 14, paidChats: 300, users: 10, perCreator: 3 } as const;
export const PERFORMANCE_GRANTS = [
  { kind: "perf_1", paidSpent: 500_000, total: 50_000 },
  { kind: "perf_2", paidSpent: 1_500_000, total: 150_000 },
] as const;
export const PERFORMANCE_DAYS = 60;
export const GRANT_QUARTER_CAP = 20_000_000;

const DAY_MS = 86_400_000;
const paidPart = sql`(${pointTransactions.amount} - ${pointTransactions.bonusAmount})`;

/** KST 분기 시작 시각 */
function quarterStart(now: Date) {
  const [y, m] = kstDay(now).split("-").map(Number);
  const q = Math.floor((m - 1) / 3) * 3 + 1;
  return new Date(`${y}-${String(q).padStart(2, "0")}-01T00:00:00+09:00`);
}

export async function settleCreatorGrants(now = new Date()) {
  const { firstPublishGrantFrom, firstPublishGrantUntil } = await getSettings(["firstPublishGrantFrom", "firstPublishGrantUntil"]);
  if (!firstPublishGrantFrom || !firstPublishGrantUntil) return null;
  const from = new Date(`${firstPublishGrantFrom}T00:00:00+09:00`);
  const until = new Date(`${firstPublishGrantUntil}T00:00:00+09:00`).getTime() + DAY_MS;
  const candidates = await db
    .select({
      id: characters.id,
      name: characters.name,
      creatorId: characters.creatorId,
      isExclusive: characters.isExclusive,
      publishedAt: characters.publishedAt,
    })
    .from(characters)
    .where(
      and(
        eq(characters.status, "published"),
        eq(characters.visibility, "public"),
        ne(characters.moderation, "violated"),
        gte(characters.publishedAt, from),
        lt(characters.publishedAt, new Date(until)),
        // 60일째 cron(09시)이 공개 시각보다 이르면 그날 늦게 넘은 성과를 놓치므로 하루 더 처리한다(사용량은 공개 후 60일까지만 센다).
        gte(characters.publishedAt, new Date(now.getTime() - (PERFORMANCE_DAYS + 1) * DAY_MS)),
      ),
    );
  if (!candidates.length) return { granted: 0, capped: false };

  const ids = candidates.map((c) => c.id);
  const given = await db.select().from(creatorGrants).where(inArray(creatorGrants.characterId, ids));
  const has = (id: string, kind: string) => given.some((g) => g.characterId === id && g.kind === kind);
  const [{ value: quarterTotal }] = await db
    .select({ value: sql<number>`coalesce(sum(${creatorGrants.stars}), 0)::int` })
    .from(creatorGrants)
    .where(gte(creatorGrants.createdAt, quarterStart(now)));
  let budget = GRANT_QUARTER_CAP - quarterTotal;
  let granted = 0;

  for (const c of candidates) {
    if (!c.publishedAt || budget <= 0) break;
    const published = c.publishedAt.getTime();
    const usage = (days: number) =>
      and(
        eq(pointTransactions.characterId, c.id),
        ne(pointTransactions.userId, c.creatorId),
        gte(pointTransactions.createdAt, c.publishedAt!),
        lte(pointTransactions.createdAt, new Date(published + days * DAY_MS)),
      );
    if (!has(c.id, "first")) {
      if (now.getTime() > published + FIRST_PUBLISH_RULE.days * DAY_MS + DAY_MS) continue; // 14일 안에 못 채움
      const [{ value: perCreator }] = await db
        .select({ value: count() })
        .from(creatorGrants)
        .where(and(eq(creatorGrants.creatorId, c.creatorId), eq(creatorGrants.kind, "first")));
      if (perCreator >= FIRST_PUBLISH_RULE.perCreator) continue;
      // 이용자마다 유료 대화 수에서 유료 몫을 돌려받은 대화(실패·잘린 답변 환불)를 뺀다(lib/creator.ts countPaidChats와 같은 기준).
      const perUser = db
        .select({
          net: sql<number>`(count(*) filter (where ${pointTransactions.type} = 'chat' and ${paidPart} < 0)
            - count(*) filter (where ${pointTransactions.type} = 'refund' and ${paidPart} > 0))::int`.as("net"),
        })
        .from(pointTransactions)
        .where(and(usage(FIRST_PUBLISH_RULE.days), inArray(pointTransactions.type, ["chat", "refund"])))
        .groupBy(pointTransactions.userId)
        .as("per_user");
      const [row] = await db
        .select({
          chats: sql<number>`coalesce(sum(greatest(${perUser.net}, 0)), 0)::int`,
          users: sql<number>`(count(*) filter (where ${perUser.net} > 0))::int`,
        })
        .from(perUser);
      if ((row?.chats ?? 0) < FIRST_PUBLISH_RULE.paidChats || (row?.users ?? 0) < FIRST_PUBLISH_RULE.users) continue;
      const stars = Math.min(c.isExclusive ? FIRST_PUBLISH_GRANT.exclusive : FIRST_PUBLISH_GRANT.general, budget);
      if (await give(c, "first", stars, `'${c.name}' 첫 공개 지원금`)) {
        budget -= stars;
        granted++;
      }
      continue;
    }
    // 성과 지원금: 첫 공개 지원금을 받은 작품만, 공개 후 60일 동안
    const [spent] = await db
      .select({ value: sql<number>`coalesce(sum(-${paidPart}), 0)::int` })
      .from(pointTransactions)
      .where(and(usage(PERFORMANCE_DAYS), inArray(pointTransactions.type, ["chat", "length", "refund"])));
    let paidBefore = given.filter((g) => g.characterId === c.id && g.kind.startsWith("perf")).reduce((s, g) => s + g.stars, 0);
    for (const step of PERFORMANCE_GRANTS) {
      if (has(c.id, step.kind) || (spent?.value ?? 0) < step.paidSpent || budget <= 0) continue;
      const stars = Math.min(step.total - paidBefore, budget);
      if (stars > 0 && (await give(c, step.kind, stars, `'${c.name}' 성과 지원금`))) {
        budget -= stars;
        paidBefore += stars;
        granted++;
      }
    }
  }
  return { granted, capped: budget <= 0 };
}

async function give(c: { id: string; creatorId: string; name: string }, kind: string, stars: number, description: string) {
  const done = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(creatorGrants)
      .values({ characterId: c.id, kind, creatorId: c.creatorId, stars })
      .onConflictDoNothing()
      .returning({ kind: creatorGrants.kind });
    if (!inserted.length) return false;
    await grantStars(c.creatorId, stars, "admin", description, c.id, tx);
    return true;
  });
  if (done) {
    await notify(c.creatorId, {
      type: "reward",
      title: `${description} ${stars.toLocaleString()}${STAR_NAME}가 적립됐어요`,
      body: kind === "first" ? "공개 14일 안에 많은 사람이 대화했어요." : "공개 60일 성과 기준을 넘었어요.",
      href: "/me/earnings",
    });
  }
  return done;
}
