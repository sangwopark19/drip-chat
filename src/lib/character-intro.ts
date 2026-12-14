import { fillPlaceholders } from "@/lib/chat-format";

/*
 * 캐릭터 페이지의 「작품 소개」: 소개(description, AI에 보내는 글)와 상세 정보의 캐릭터 정보(info, AI에 보내지 않는 글)를
 * 한 덩어리로 이어 보여 준다. 소개가 먼저, 캐릭터 정보가 다음이다.
 */

/** 공개 화면에서 독자를 가리키는 말 (대화에서는 독자가 정한 이름으로 바뀐다) */
export const READER_WORD = "당신";

/**
 * 공개 화면(상세·카드·검색 미리보기)에 보일 제작자 글(소개·상세 정보·등장인물 역할·제작자 코멘트):
 * {{user}}는 '당신', {{char}}는 캐릭터 이름으로 바꾼다.
 * 이 글들은 AI에 보낼 때 독자 이름으로 바뀌지만(lib/ai/prompt.ts), 공개 화면은 누가 볼지 모르니 '당신'으로 부른다.
 * 바로 뒤의 조사는 '당신'·이름 받침에 맞춘다 ("{{user}}가" → "당신이").
 */
export function publicText(text: string, name: string) {
  // '{{user}}님'은 '당신님'이 아니라 '당신'으로 부른다. 님·당신 모두 받침이 있어 뒤의 조사는 그대로 맞는다.
  return fillPlaceholders(text.replace(/\{\{\s*user\s*\}\}\s*님/gi, READER_WORD), { user: READER_WORD, char: name });
}

/** 보여 줄 문단 (빈 글은 뺀다). name을 넘기면 이름 자리({{user}}·{{char}})를 채운다 */
export function introSections(description: string, info: unknown, name?: string): string[] {
  const extra = typeof info === "string" ? info.trim() : "";
  const sections = [description.trim(), extra].filter(Boolean);
  return name === undefined ? sections : sections.map((section) => publicText(section, name));
}

/** 목록 카드에 보일 소개 한 줄: 한 줄 소개가 있으면 그것, 없으면 캐릭터 소개 (이름 자리는 publicText로 채운다) */
export function cardBlurb(c: { name: string; description: string; tagline?: string | null }) {
  return publicText(c.tagline?.trim() || c.description, c.name);
}

/**
 * 작품 표지 주소: 제작자가 넣은 썸네일, 없으면 대표 이미지(비공개 에셋을 건너뛴 첫 이미지).
 * SQL의 coverImageUrl(lib/queries/characters.ts)과 같은 규칙이다. 대화방 얼굴은 표지가 아니라 대표 이미지를 쓴다.
 */
export function characterCoverUrl(c: { coverImage?: string | null; images: readonly { url: string; hidden?: boolean }[] }) {
  if (c.coverImage && !c.images.some((i) => i.hidden && i.url === c.coverImage)) return c.coverImage;
  return c.images.find((i) => !i.hidden)?.url ?? null;
}
