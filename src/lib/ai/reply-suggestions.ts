import { stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import { withJosa } from "@/lib/josa";

/*
 * 대화방 「추천 답장」(api/chat/suggest)의 지시문과 응답 해석. 라우트에서 떼어 DB·세션 없이 테스트한다.
 *
 * JSON 배열 대신 번호 붙인 세 줄을 받는다. 함께 보내는 시스템 프롬프트가 "대사는 큰따옴표로 감싼다"고 지시해서, JSON을 요구하면
 * 모델이 문자열 안에 큰따옴표·줄바꿈을 그대로 쓰거나 문자열을 “ ”로 감싸 응답 전체를 읽지 못했다(2026-12 운영 502).
 * 구조화 출력(response_format)은 보조 모델을 환경 변수로 바꿀 수 있고 Venice가 모든 모델에 보장하지 않아 기대지 않는다.
 */

const REPLY_COUNT = 3;
/** AI 공급자 키가 없는 개발 환경에서 돌려주는 답장 */
export const MOCK_REPLY_SUGGESTIONS = ["*조용히 고개를 끄덕인다* 계속 얘기해 줘.", "그게 무슨 뜻이야?", "*주변을 둘러본다* 여긴 어디지?"];
const DIRECTIONS = ["호응", "질문", "돌발 행동"];

/** maxChars는 답변 하나의 길이다. 누르면 바로 보내는 체험방은 좁은 화면에서 두 줄을 넘지 않게 더 짧게 받는다. */
export function replySuggestionInstruction(userName: string, maxChars = 60) {
  return [
    `위 대화에서 ${withJosa(userName, "가")} 다음에 할 법한 답변 ${REPLY_COUNT}개를 서로 다른 방향(${DIRECTIONS.join("/")})으로 만들어라. 각 답변은 ${maxChars}자 이내, 행동은 *별표*로 감싼다.`,
    "아래처럼 답변마다 번호를 붙여 한 줄씩, 세 줄만 출력한다. 답변 안에서 줄을 바꾸지 않고, 방향 이름이나 설명은 쓰지 않는다.",
    "1. …\n2. …\n3. …",
  ].join("\n");
}

/** 줄 앞의 번호·목록 기호. 별표는 행동 묘사라 목록 기호로 보지 않는다 */
const LIST_MARK = /^[ \t]*(?:\d{1,2}[.)](?!\d)|[-•](?=[ \t]))[ \t]*/m;
/** 명단에 없는 이름의 화자 표시. 추천 답장에는 화자 표시가 필요 없으므로 뒤에 무엇이 오든 뺀다 */
const ANY_SPEAKER_MARK = /(?<![\p{L}\p{N}_.])@[^@\s"“”<>*]{1,30}@[ \t]*/gu;
/** 답변 앞에 따라 쓴 방향 이름: `호응: `, `(질문) ` */
const DIRECTION_LABEL = new RegExp(`^(?:\\*{0,2}(?:${DIRECTIONS.join("|")})\\*{0,2}\\s*[:：]\\*{0,2}|[(\\[](?:${DIRECTIONS.join("|")})[)\\]])\\s*`);

/**
 * 모델 응답에서 추천 답장을 최대 3개 읽는다. 읽을 수 있는 것만 돌려주고, 하나도 없으면 빈 배열이다.
 * truncated: 출력 한도에서 잘린 응답. 끝맺지 못한 마지막 답변을 뺀다.
 */
export function parseReplySuggestions(text: string, opts: { userName: string; roster?: SpeakerRoster; truncated?: boolean }): string[] {
  const body = stripSpeakerMarkers(text.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").replace(/^[ \t]*```.*$/gm, ""), opts.roster)
    .replace(ANY_SPEAKER_MARK, "")
    .trim();
  let items = numberedItems(body);
  if (!items.length) items = jsonItems(body);
  if (!items.length) items = plainLines(body);
  if (opts.truncated) items = items.slice(0, -1);
  return items
    .map((item) => {
      const reply = oneLine(item).replace(DIRECTION_LABEL, "");
      const name = `${opts.userName}:`;
      return reply.startsWith(name) ? reply.slice(name.length).trim() : reply;
    })
    .filter(Boolean)
    .slice(0, REPLY_COUNT);
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** 번호 붙인 답변. 첫 번호 앞의 글과, 빈 줄 뒤에 덧붙인 설명은 버린다 */
function numberedItems(body: string) {
  return body.split(LIST_MARK).slice(1).map((item) => item.split(/\n[ \t]*\n/)[0]);
}

/** 번호를 빼먹고 답변만 세 줄 쓴 응답. 줄 수가 다르면 거절·설명 글일 수 있어 받지 않는다 */
function plainLines(body: string) {
  const lines = body.split("\n").filter((line) => line.trim());
  return lines.length === REPLY_COUNT && !/^[[{]/.test(body) ? lines.map(unquoteItem) : [];
}

/** 문자열 배열로 온 응답. 올바른 JSON이면 그대로, 깨졌으면 항목 경계로 나눠 항목마다 읽는다 */
function jsonItems(body: string): string[] {
  const start = body.search(/\[\s*["“]/);
  if (start < 0) return [];
  try {
    const list = JSON.parse(body.slice(start, body.lastIndexOf("]") + 1)) as unknown[];
    return list.filter((item): item is string => typeof item === "string");
  } catch {
    const rest = body.slice(start + 1);
    // 마지막 항목을 닫는 따옴표 뒤의 ] 까지. 잘린 응답이면 ] 가 없다.
    const list = rest.match(/^[\s\S]*["”]\s*,?\s*(?=\])/)?.[0] ?? rest;
    return list.split(/(?<=["”])\s*,\s*(?=["“])|(?<=["”,])[ \t]*\n\s*(?=["“])/).map(unquoteItem);
  }
}

/** 깨진 배열의 항목 하나에서 문자열을 감싼 따옴표를 벗긴다. 대사의 따옴표와 짝이 맞게 벗길 수 없으면 빈 글이다 */
function unquoteItem(item: string): string {
  const raw = oneLine(item).replace(/(?: [\]}]+|,| )+$/, "");
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === "string") return value;
  } catch {
    // 아래에서 따옴표 짝으로 읽는다.
  }
  const text = raw.replace(/\\n/g, " ").replace(/\\(["\\/])/g, "$1");
  const head = /^["“]/.test(text) ? 1 : 0;
  const tail = /["”]$/.test(text) ? 1 : 0;
  const candidates = [text.slice(head, text.length - tail), text.slice(head), text.slice(0, text.length - tail), text];
  return candidates.find(quotesPaired) ?? "";
}

/** 큰따옴표가 여는 것과 닫는 것으로 차례대로 짝이 맞는지. 곧은 따옴표는 글 앞이나 공백·지문 뒤에 있어야 여는 것으로 본다 */
function quotesPaired(text: string) {
  let open = false;
  for (const { 0: quote, index } of text.matchAll(/["“”]/g)) {
    if (open ? quote === "“" : quote === "”" || (quote === '"' && index > 0 && !/[\s*(]/.test(text[index - 1]))) return false;
    open = !open;
  }
  return !open;
}
