/**
 * 2026-10-30 투킷 카테고리 12종으로 바꾸기 전 id → 새 id. 시드·운영 SQL(scripts/ops/2026-10-30-tookit-categories.sql)이 캐릭터·홈 섹션을
 * 옮길 때와, 이전 /category/… 주소를 새 주소로 보낼 때 쓴다.
 */
export const CATEGORY_RENAMES: Record<string, string> = {
  romance: "romance",
  rofan: "fantasy",
  office: "romance",
  school: "sports",
  idol: "drama",
  game: "simulation",
  fantasy: "fantasy",
  sf: "fantasy",
  mystery: "horror",
  healing: "comic",
  comedy: "comic",
  simulation: "simulation",
  horror: "horror",
  action: "action",
};
