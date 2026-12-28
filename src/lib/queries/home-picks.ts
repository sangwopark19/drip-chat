import "server-only";
import { and, desc, eq, gt, gte, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters, user } from "@/db/schema";
import { FRESH_DAYS, FRESH_MIN_QUALITY } from "@/lib/discover";
import {
  cardColumns, listableWhere, pairingPreferenceOrder, pairingPreferenceWhere, publicDescription, type CharacterCardData,
} from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

/** 홈 전체에서 더보기로 끝까지 볼 수 있는 작품 수 */
const POOL_SIZE = 60;

/**
 * 작품 완성도. 소개 분량(40)·공개 그림 수(40)·시작 장면 분량(20)에 제작자와 운영 계정을 뺀 대화 수(40)를 더한다.
 * 그림체나 문장력은 판정하지 못한다. 꼭 올리거나 내릴 작품은 관리자 '홈 캐릭터'에서 정한다.
 * 요청마다 공개작 전체를 계산하므로 공개작이 수천 편이 되면 저장할 때 계산하는 열로 옮긴다.
 */
const quality = sql<number>`(
  least(char_length(${publicDescription}), 800) / 800.0 * 40
  + least((
    select count(*) from jsonb_array_elements(${characters.images}) img where (img->>'hidden') is distinct from 'true'
  ), 8) / 8.0 * 40
  + least((
    select coalesce(sum(char_length(concat(scene->>'situation', scene->>'firstMessage', scene->>'playGuide'))), 0)
    from jsonb_array_elements(${characters.scenarios}) scene
  ), 800) / 800.0 * 20
  + least(ln(1 + ${characters.chatCount}) / ln(101), 1) * 40
)::float8`;

export type HomePicks = {
  /** 완성도순 공개작. 관계 장르를 골랐으면 그 장르가 먼저다 */
  works: CharacterCardData[];
  /** 완성도 기준을 넘긴 신작, 최근 공개순 */
  fresh: CharacterCardData[];
};

/** 홈 전체의 자동 추천 순서. 노출 조건은 다른 홈 목록과 같다. */
export async function homePicks(viewer: CurrentUser | null, pairing: string): Promise<HomePicks> {
  await connection();
  const pick = (...where: SQL[]) => db.select(cardColumns)
    .from(characters).innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(listableWhere(viewer), pairingPreferenceWhere(pairing), ...where)).limit(POOL_SIZE);
  // 신작이 많아도 완성도순 목록의 자리를 차지하지 않게 따로 고른다.
  const [works, fresh] = await Promise.all([
    pick().orderBy(...pairingPreferenceOrder(pairing), desc(quality), desc(characters.publishedAt), characters.id),
    pick(gt(characters.publishedAt, new Date(Date.now() - FRESH_DAYS * 86_400_000)), gte(quality, FRESH_MIN_QUALITY))
      .orderBy(desc(characters.publishedAt), characters.id),
  ]);
  return { works, fresh };
}
