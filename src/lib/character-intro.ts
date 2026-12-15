import type { IntroDesign, IntroFormat } from "@/lib/intro-design";
import { fillPlaceholders } from "@/lib/chat-format";

/*
 * 캐릭터 페이지의 「작품 소개」: 공개 소개(description)와 예전 상세 정보의 캐릭터 정보(info)를
 * 한 덩어리로 이어 보여 준다. 소개가 먼저, 캐릭터 정보가 다음이다.
 */

/** 공개 화면에서 독자를 가리키는 말 (대화에서는 독자가 정한 이름으로 바뀐다) */
export const READER_WORD = "당신";

/**
 * 공개 화면(상세·카드·검색 미리보기)에 보일 제작자 글(소개·상세 정보·등장인물 역할·제작자 코멘트):
 * {{user}}는 '당신', {{char}}는 캐릭터 이름으로 바꾼다.
 * 공개 화면은 누가 볼지 모르니 '당신'으로 부른다.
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

/** 공개 글의 일반 텍스트 원본. 이름 자리는 카드와 대표 대사가 각각의 규칙대로 처리한다. */
export function publicIntroText(c: { description: string; details?: { info?: string } }) {
  return introSections(c.description, c.details?.info).join("\n\n");
}

/** 기존 작품은 편집·복원 때만 두 칸으로 분리한다. 공개 글에는 요약을 절대 합치지 않는다. */
export function splitIntroduction<T extends { info?: string }>(c: { description: string; aiSummary?: string | null; details: T; introFormat?: IntroFormat; introDesign?: IntroDesign | null }) {
  const { info, ...details } = c.details;
  const introFormat: IntroFormat = c.introDesign?.format ?? c.introFormat ?? "plain";
  return {
    description: c.introDesign?.source ?? introSections(c.description, info).join("\n\n"),
    introFormat,
    aiSummary: c.aiSummary ?? (introFormat === "plain" ? c.description : ""),
    details,
  };
}

/** 목록 카드에 보일 소개 한 줄: 한 줄 소개가 있으면 그것, 없으면 작품 소개 (이름 자리는 publicText로 채운다) */
export function cardBlurb(c: { name: string; description: string; tagline?: string | null; details?: { info?: string } }) {
  return publicText(c.tagline?.trim() || publicIntroText(c), c.name).slice(0, 320);
}

/**
 * 작품 표지 주소: 제작자가 넣은 썸네일, 없으면 대표 이미지(비공개 에셋을 건너뛴 첫 이미지).
 * SQL의 coverImageUrl(lib/queries/characters.ts)과 같은 규칙이다. 대화방 얼굴은 표지가 아니라 대표 이미지를 쓴다.
 */
export function characterCoverUrl(c: { coverImage?: string | null; images: readonly { url: string; hidden?: boolean }[] }) {
  if (c.coverImage && !c.images.some((i) => i.hidden && i.url === c.coverImage)) return c.coverImage;
  return c.images.find((i) => !i.hidden)?.url ?? null;
}
