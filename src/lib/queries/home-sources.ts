import "server-only";
import { and, asc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { characters, homeSections } from "@/db/schema";
import { contestPicks } from "@/lib/contest-entries";
import type { Executor } from "@/lib/points";
import { publicListingWhere } from "@/lib/queries/characters";

/** 홈 조회·관리자 후보·저장 시 같은 시각 기준의 응모 및 부스트 조건을 적용한다. */
export async function homeSources(now: Date, tx: Executor = db) {
  const [rows, { featured, boosted }] = await Promise.all([
    tx.select().from(homeSections).where(eq(homeSections.active, true)).orderBy(asc(homeSections.sortOrder), asc(homeSections.createdAt)),
    contestPicks(now, tx),
  ]);
  // 운영 부스트 섹션이 없을 때는 기존처럼 공모전에서 부여한 부스트만 자동으로 연다.
  const regular = rows.some(row => row.kind === "boost")
    ? await tx.select({ id: characters.id }).from(characters)
      .where(and(publicListingWhere(), gt(characters.boostUntil, now)))
    : [];
  const candidates = {
    christmas: featured.find(f => f.slug === "christmas")?.ids ?? [],
    boost: [...new Set([...boosted, ...regular.map(item => item.id)])],
  };
  return { rows, featured, candidates, hasContestBoost: boosted.length > 0 };
}
