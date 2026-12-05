/*
 * 캐릭터 페이지의 「작품 소개」: 소개(description, AI에 보내는 글)와 상세 정보의 캐릭터 정보(info, AI에 보내지 않는 글)를
 * 한 덩어리로 이어 보여 준다. 소개가 먼저, 캐릭터 정보가 다음이다.
 */

/** 보여 줄 문단 (빈 글은 뺀다) */
export function introSections(description: string, info: unknown): string[] {
  const extra = typeof info === "string" ? info.trim() : "";
  return [description.trim(), extra].filter(Boolean);
}
