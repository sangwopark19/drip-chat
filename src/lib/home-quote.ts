import { fillPlaceholders, parseAssistantText } from "@/lib/chat-format";
import { chatRoster, isPlayerSpeaker } from "@/lib/cast-format";
import { segmentReply, inlineText } from "@/lib/chat-segments";
import { NO_BODY_IMAGES, plainText } from "@/lib/chat-markdown";
import { chatPlainText } from "@/lib/chat-preview";

/*
 * 홈 화면의 '대사 한 줄' (서버·클라이언트 공용, 순수 함수).
 * 대사 전용 칸이 없어서 소개 글·첫 대사·대화방의 마지막 메시지에서 따옴표로 묶인 말을 골라 쓴다.
 * 고를 말이 없으면 null을 돌려주고, 화면은 소개 글이나 메시지 본문을 그대로 보여 준다.
 */

/** 대사로 쓰기에 알맞은 길이 (글자 수) */
export const QUOTE_MIN = 6;
export const QUOTE_MAX = 64;

const DOUBLE_RE = /["“”]([^"“”\n]+)["“”]|「([^「」\n]+)」|『([^『』\n]+)』/g;
/** 소개 글은 작은따옴표로 대사를 적는 일이 많다. 줄임표 뒤 아포스트로피(don't)를 대사로 읽지 않게 앞뒤가 글자가 아닐 때만 읽는다 */
const SINGLE_RE = /(?<![\p{L}\p{N}])['‘]([^'‘’\n]+)['’](?![\p{L}\p{N}])/gu;

/** 글에서 따옴표로 묶인 말을 나온 순서대로 꺼낸다 (따옴표는 뺀다) */
export function quotedLines(text: string, opts: { single?: boolean } = {}): string[] {
  const found: { at: number; line: string }[] = [];
  for (const m of text.matchAll(DOUBLE_RE)) found.push({ at: m.index, line: (m[1] ?? m[2] ?? m[3]).trim() });
  if (opts.single) for (const m of text.matchAll(SINGLE_RE)) found.push({ at: m.index, line: m[1].trim() });
  return found
    .sort((a, b) => a.at - b.at)
    .map((f) => f.line)
    .filter(Boolean);
}

/** 긴 대사는 문장 단위로 앞에서부터 QUOTE_MAX 안에 들어가는 만큼만 남긴다. 첫 문장부터 넘치면 null */
function fitQuote(line: string): string | null {
  if (line.length <= QUOTE_MAX) return line;
  let kept = "";
  for (const sentence of line.split(/(?<=[.!?…。])\s+/)) {
    const next = kept ? `${kept} ${sentence}` : sentence;
    if (next.length > QUOTE_MAX) break;
    kept = next;
  }
  return kept || null;
}

/**
 * 글에서 화면에 크게 세울 대사 하나를 고른다: 처음 나오는, 길이가 알맞은 말.
 * 이용자 이름 자리({{user}})가 든 말은 홈에서 채울 이름이 없으므로 건너뛴다.
 */
export function pullQuote(text: string | null | undefined, opts: { single?: boolean } = {}): string | null {
  if (!text) return null;
  for (const line of quotedLines(text, opts)) {
    if (/\{\{\s*user\s*\}\}/i.test(line)) continue;
    const fitted = fitQuote(line);
    if (fitted && fitted.length >= QUOTE_MIN) return fitted;
  }
  return null;
}

/** 화자 표식을 먼저 해석해야 이용자 역 대사가 작품의 대표 대사·최근 인용에 섞이지 않는다. */
function markedQuotes(body: string, opts: Parameters<typeof chatPlainText>[1] = {}, opening = false) {
  if (!body.includes("@")) return null;
  // 카드 조회에는 인물 목록이 없다. 따옴표 안쪽에 직접 쓴 표시도 인식한다.
  const inside = [...body.matchAll(/["“「『]@([^@\n"“”<>*]{1,30})@/g)].map((m) => ({ name: m[1] }));
  const user = opts.names?.user;
  const speakers = chatRoster([...(opts.cast ?? []), ...inside], opts.characterName ?? "", user ?? "");
  const parts = segmentReply(body, { source: opening ? "opening" : "assistant", speakers, images: NO_BODY_IMAGES }) ?? [];
  if (!parts.some((s) => s.type === "dialogue" && s.speaker)) return null;
  return parts.flatMap((s) => {
    if (s.type !== "dialogue" || (!opening && !s.speaker)) return [];
    if (s.speaker && (isPlayerSpeaker(s.speaker, user) || /^\{\{\s*user\s*\}\}$/i.test(s.speaker))) return [];
    return [inlineText(s.children)];
  }).join("\n");
}

/**
 * 캐릭터를 소개하는 대사 한 줄. 제작자가 소개 글에 적은 대사를 먼저 쓰고, 없으면 첫 시작 설정의 첫 대사에서 고른다.
 * 첫 대사는 상세 화면의 시작 상황 미리보기에 공개되는 글이다.
 */
export function openingLine(c: { name: string; description: string; firstMessage?: string | null }): string | null {
  const fromDescription = pullQuote(markedQuotes(c.description, { characterName: c.name }, true) ?? c.description, { single: true });
  if (fromDescription) return fillPlaceholders(fromDescription, { user: "", char: c.name });
  if (!c.firstMessage) return null;
  // 화면과 같은 규칙으로 상태 태그·마크다운·이미지를 걷어낸 뒤 큰따옴표 대사만 본다 (작은따옴표는 속마음 표기라 뺀다).
  const body = plainText(parseAssistantText(c.firstMessage).body);
  const quote = pullQuote(markedQuotes(body, { characterName: c.name }, true) ?? body);
  return quote ? fillPlaceholders(quote, { user: "", char: c.name }) : null;
}

/** 최근 대화 카드의 한 줄: 마지막 메시지의 마지막 대사. 대사가 없으면 본문 앞부분을 그대로 보여 준다 */
export function resumeLine(text: string | null | undefined, opts: Parameters<typeof chatPlainText>[1] = {}): { line: string; quoted: boolean } {
  const body = chatPlainText(text, opts);
  const marked = text?.includes("@")
    ? markedQuotes(parseAssistantText(text, { statusWindow: opts.statusWindow, names: opts.names ?? undefined }).body, opts)
    : null;
  const last = quotedLines(marked ?? body).findLast((line) => line.length >= 2);
  if (last) return { line: last.slice(0, 80), quoted: true };
  if (marked === "") return { line: "AI가 작성한 이용자 역 대사", quoted: false };
  return { line: (marked ?? body).replace(/\s+/g, " ").trim().slice(0, 80), quoted: false };
}
