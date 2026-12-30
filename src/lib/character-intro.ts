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

/** 보여 줄 문단 (빈 글은 뺀다). name을 넘기면 화면에 보일 글로 다듬는다: 이름 자리({{user}}·{{char}})를 채우고 앞뒤 꾸밈 줄을 거른다 */
export function introSections(description: string, info: unknown, name?: string): string[] {
  const extra = typeof info === "string" ? info.trim() : "";
  if (name === undefined) return [description.trim(), extra].filter(Boolean);
  return [description, extra].map((section) => trimDecor(publicText(section, name))).filter(Boolean);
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

const DECOR = String.raw`[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{FE0F}\u{200D}\u{20E3}\u{2190}-\u{2BFF}\u{3013}]`;
const DECOR_ALL = new RegExp(DECOR, "gu");
/** 줄 양끝의 그림·구분선·글머리표. 대사를 여는 따옴표와 말줄임표는 남긴다 */
const DECOR_EDGE = new RegExp(String.raw`^(?:${DECOR}|[\s\-–—_=~*#>|/\\:;,·ㆍ•ㅡ])+|(?:${DECOR}|[\s\-–—_=*#|/\\·ㆍ•ㅡ])+$`, "gu");
const QUOTED = /^(?:["“”]([^"“”]+)["“”]|['‘’]([^'‘’]+)['‘’]|「([^」]+)」|『([^』]+)』)/u;
/** "이름: 도재윤"·"[세계관]"처럼 항목이나 머리글인 줄 */
const LABEL = /^(?:[^\s:：.!?…"“'‘]{1,8}(?: [^\s:：.!?…"“'‘]{1,8})?\s*[:：](?!\d)|[[【〈《<].*[\]】〉》>]$)/u;
const CARD_LINE_MAX = 120;

/** 그림·구분선만 있는 줄인지 (카드의 한 줄과 같은 기준) */
export const isDecor = (line: string) => !line.replace(DECOR_EDGE, "").trim();

/** 제작자 글 앞뒤의 꾸밈 줄과 빈 줄을 거른다. 글 사이의 꾸밈은 남긴다. 보일 때만 쓰고 저장한 글은 바꾸지 않는다 */
export function trimDecor(text: string) {
  const lines = text.split("\n");
  const first = lines.findIndex((line) => !isDecor(line));
  if (first < 0) return "";
  return lines.slice(first, lines.findLastIndex((line) => !isDecor(line)) + 1).join("\n").trim();
}

const letters = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

/**
 * 작품 카드와 홈 대표 작품의 이야기 한 줄.
 * 1. 한 줄 소개가 있으면 양끝의 그림·구분선만 떼고 그대로 쓴다.
 * 2. 없으면 소개에서 그림·주소·태그·꾸밈 기호를 지우고, 항목("이름: …")이나 머리글이 아닌 첫 줄을 쓴다.
 *    그 줄이 대사로 시작하면 대사만 보인다.
 * 3. 그래도 읽을 글이 없으면 빈 문자열이다. 카드는 이름만 보인다.
 * 결과를 한 줄 소개로 다시 넣어도 같은 값이 나온다(목록이 브라우저로 보낼 때 원문 대신 이 값만 싣는다).
 */
export function cardLine(c: { name: string; tagline?: string | null; description?: string }) {
  const tagline = publicText(c.tagline ?? "", c.name).replace(/\s+/g, " ").replace(DECOR_EDGE, "").trim();
  if (letters(tagline) > 1) return tagline.slice(0, CARD_LINE_MAX).trim();
  const text = publicText(c.description ?? "", c.name)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+|<[^>\n]*>|(^|\s)#[^\s#]+/gi, " ")
    .replace(/\*+|_{2,}|`+/g, "")
    .replace(DECOR_ALL, " ");
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+/g, " ").replace(DECOR_EDGE, "").trim();
    if (letters(line) < 8 || LABEL.test(line)) continue;
    const quote = QUOTED.exec(line)?.slice(1).find(Boolean)?.trim();
    return (quote && letters(quote) > 5 ? `“${quote.slice(0, CARD_LINE_MAX - 2)}”` : line.slice(0, CARD_LINE_MAX)).trim();
  }
  return "";
}

/**
 * 작품 표지 주소: 제작자가 넣은 썸네일, 없으면 대표 이미지(비공개 에셋을 건너뛴 첫 이미지).
 * SQL의 coverImageUrl(lib/queries/characters.ts)과 같은 규칙이다. 대화방 얼굴은 표지가 아니라 대표 이미지를 쓴다.
 */
export function characterCoverUrl(c: { coverImage?: string | null; images: readonly { url: string; hidden?: boolean }[] }) {
  if (c.coverImage && !c.images.some((i) => i.hidden && i.url === c.coverImage)) return c.coverImage;
  return c.images.find((i) => !i.hidden)?.url ?? null;
}
