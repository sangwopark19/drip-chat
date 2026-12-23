import "server-only";
import { and, asc, eq, gt, or } from "drizzle-orm";
import { db } from "@/db";
import { characters, homeSections } from "@/db/schema";
import { contestPicks } from "@/lib/contest-entries";
import { FRESH_DAYS } from "@/lib/discover";
import type { Executor } from "@/lib/points";
import { publicListingWhere } from "@/lib/queries/characters";

/**
 * 홈 조회·관리자 후보·저장 시 같은 시각 기준의 응모 및 부스트 조건을 적용한다.
 * 신작 부스트는 공모전 신작 부문, 공개한 지 FRESH_DAYS가 안 된 작품, 운영자가 부스트를 켠 작품을 합친다.
 * 운영자가 홈 섹션에 '신작 부스트'를 추가하지 않아도 대상은 같다.
 */
export async function homeSources(now: Date, tx: Executor = db) {
  const [rows, { featured, boosted }, fresh] = await Promise.all([
    tx.select().from(homeSections).where(eq(homeSections.active, true)).orderBy(asc(homeSections.sortOrder), asc(homeSections.createdAt)),
    contestPicks(now, tx),
    tx.select({ id: characters.id }).from(characters).where(and(publicListingWhere(), or(
      gt(characters.boostUntil, now), gt(characters.publishedAt, new Date(now.getTime() - FRESH_DAYS * 86_400_000)),
    ))),
  ]);
  const candidates = {
    christmas: featured.find(f => f.slug === "christmas")?.ids ?? [],
    boost: [...new Set([...boosted, ...fresh.map(item => item.id)])],
  };
  return { rows, featured, candidates };
}
