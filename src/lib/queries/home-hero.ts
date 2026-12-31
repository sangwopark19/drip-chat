import "server-only";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { listableWhere, publicListingWhere } from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

/** 후보 중 가입 없이 바로 열 수 있는 작품의 첫 시작 설정 ID. 조건은 비회원 체험(lib/guest/scenes.ts guestEligible)과 같다. */
export async function openScenes(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  await connection();
  const sceneId = sql<string | null>`${characters.scenarios} -> 0 ->> 'id'`;
  const rows = await db.select({ id: characters.id, sceneId }).from(characters)
    .where(and(inArray(characters.id, ids), publicListingWhere(), eq(characters.isAdult, false)));
  return new Map(rows.flatMap(row => row.sceneId ? [[row.id, row.sceneId] as const] : []));
}

/** 관계 값별로 이 방문자가 볼 수 있는 공개작 수 */
export async function pairingCounts(viewer: CurrentUser | null): Promise<Record<string, number>> {
  await connection();
  const rows = await db.select({ pairing: characters.pairing, n: count() }).from(characters)
    .where(listableWhere(viewer)).groupBy(characters.pairing);
  return Object.fromEntries(rows.map(row => [row.pairing, row.n]));
}
