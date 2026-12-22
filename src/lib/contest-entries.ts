import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters, characterTags, tags } from "@/db/schema";
import { liveEvents, storedEvents } from "@/lib/event-catalog";
import { classifyEntry, divisionFor, type ContestCandidate, type EventContest } from "@/lib/events";
import type { Executor } from "@/lib/points";

/** 태그 순서 변경과 작품의 일반 수정은 응모 시각을 바꾸지 않는다. 제거했다가 다시 붙이면 새 신청이다. */
export async function saveCharacterTags(
  tx: Executor,
  characterId: string,
  names: string[],
  work: { publishedAt: Date | null; public: boolean; isExclusive: boolean; scenarioCount: number },
  now: Date,
) {
  const old = await tx.delete(characterTags).where(eq(characterTags.characterId, characterId)).returning();
  if (!names.length) return;
  await tx.insert(tags).values(names.map((name) => ({ name }))).onConflictDoNothing();
  const rows = await tx.select({ id: tags.id, name: tags.name }).from(tags).where(inArray(tags.name, names));
  const events = await storedEvents(tx);
  const links = rows.map(({ id: tagId, name }) => {
    const previous = old.find((r) => r.tagId === tagId);
    // 예전 초안은 이번에 처음 전체 공개되는 순간부터 실제 응모가 가능하다.
    const firstPublication = work.public && work.publishedAt?.getTime() === now.getTime();
    const taggedAt = previous ? previous.taggedAt : now;
    const entry = events.find(({ event }) => event.contest?.tag === name);
    const contest = entry?.event.contest;
    const accepting = entry && !entry.hidden && !entry.event.unpublished && now >= entry.event.startsAt;
    const d = contest && divisionFor(contest, work.publishedAt);
    const eligible = d && work.public && (!d.exclusiveOnly || work.isExclusive) && work.scenarioCount >= (d.minScenarios ?? 0);
    const enteredAt = eligible ? previous?.enteredAt ?? (accepting && (taggedAt || firstPublication) ? now : null) : null;
    return { characterId, tagId, sortOrder: names.indexOf(name), taggedAt, enteredAt };
  });
  if (links.length) await tx.insert(characterTags).values(links);
}

export const candidateColumns = {
  id: characters.id,
  creatorId: characters.creatorId,
  publishedAt: characters.publishedAt,
  isExclusive: characters.isExclusive,
  status: characters.status,
  visibility: characters.visibility,
  moderation: characters.moderation,
  reviewStatus: characters.reviewStatus,
  taggedAt: characterTags.taggedAt,
  enteredAt: characterTags.enteredAt,
  scenarioCount: sql<number>`jsonb_array_length(${characters.scenarios})`,
};

/** 대화 수나 화면 정렬에 영향을 받지 않도록 조건을 통과한 작품에만 응모 순으로 한도를 적용한다. */
export function judgeEntries<T extends ContestCandidate & { id: string; creatorId: string }>(contest: EventContest, rows: T[]) {
  const entries = rows.map((c) => ({ ...c, ...classifyEntry(contest, c) }));
  const eligible = entries.filter((c) => !c.issues.length);
  eligible.sort((a, b) => a.enteredAt!.getTime() - b.enteredAt!.getTime() || a.id.localeCompare(b.id));
  const counts = new Map<string, number>();
  for (const e of eligible) {
    const key = JSON.stringify([e.creatorId, e.division!.value]);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > contest.limitPerDivision) e.issues.push(`부문별 ${contest.limitPerDivision}편 초과`);
  }
  return entries;
}

/** 홈에서는 명단이나 이메일을 가져오지 않고 판정에 필요한 열만 읽는다. 실제 표시에는 목록의 차단·성인 필터도 적용한다. */
export async function contestPicks(now: Date, tx: Executor = db) {
  const featured: { slug: string; tag: string; title: string; ids: string[] }[] = [];
  const boosted: string[] = [];
  for (const event of await liveEvents(tx)) {
    const contest = event.contest;
    if (!contest || event.unpublished || now < event.startsAt) continue;
    const lastBoost = Math.max(...contest.divisions.map((d) => d.entryUntil.getTime() + (d.boostDays ?? 0) * 86_400_000));
    if (now > event.endsAt && now.getTime() >= lastBoost) continue;
    const rows = await tx.select(candidateColumns).from(characterTags)
      .innerJoin(tags, eq(tags.id, characterTags.tagId))
      .innerJoin(characters, eq(characters.id, characterTags.characterId))
      .where(and(eq(tags.name, contest.tag), eq(characters.status, "published")));
    const valid = judgeEntries(contest, rows).filter((e) => !e.issues.length && e.enteredAt! <= now);
    const ids = valid.map((e) => e.id);
    if (now >= contest.featureFrom && now <= event.endsAt && ids.length) {
      featured.push({ slug: event.slug, tag: contest.tag, title: contest.featureTitle, ids });
    }
    for (const e of valid) {
      const days = e.division?.boostDays;
      if (days && now.getTime() < e.enteredAt!.getTime() + days * 86_400_000) boosted.push(e.id);
    }
  }
  return { featured, boosted };
}
