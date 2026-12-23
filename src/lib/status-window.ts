import type { StatusWindowConfig, StatusWindowSource } from "@/db/schema";
import { normalizeGameValues } from "@/lib/game";
import { parseStatusTemplate, type StatusTemplateNode } from "@/lib/status-template";

export type { StatusWindowButtonGroup, StatusWindowConfig, StatusWindowField, StatusWindowSource } from "@/db/schema";

/*
 * 고정 상태창 (서버·클라이언트 공용, 순수 함수)
 *
 * 제작자가 캐릭터 설정에서 항목(날짜·시간·호감도 …)을 정해 두면, 모델이 답변 맨 끝에 한 줄짜리 태그로 값을 적는다.
 *
 *   <status date="10월 14일 저녁" location="학교 옥상" emotion="웃음"/>
 *   *노을이 번지는 옥상 난간에 기대어 선다.* "왔네?"
 *   <hud 날짜="10월 14일 수요일" 시간="18:30" 호감도="35"/>
 *
 * 이 태그는 상태창을 켠 작품에서만 본문에서 빼고(parseAssistantText의 statusWindow) 대화 화면 위 고정 상태창에 보여 준다.
 * 상태창이 없는 작품은 제작자 프롬프트가 같은 모양(<HUD HP=30>)의 글을 쓰게 해도 본문 그대로 둔다.
 *
 * 형식을 이렇게 정한 이유
 * - 첫 줄 상태 태그(<status …/>)와 같은 모양이라 모델이 이미 잘 따르고, 열고 닫는 글자가 적어 JSON·표보다 토큰이 적게 든다.
 * - 태그 이름을 hud로 따로 두어 status 태그와 섞이지 않고(그 태그의 형식·파서는 건드리지 않는다), 제작자가 프롬프트로 직접 쓰게 한
 *   마크다운 상태창(표·코드 블록)은 태그가 아니라서 그대로 본문에 남는다.
 * - 속성 이름을 항목 이름으로 써서 값의 뜻이 태그 안에 드러난다. 기록에 남은 지난 태그만 보고도 모델이 값을 이어 간다.
 * - 속성 하나가 닫힐 때마다 값이 완성되므로, 스트리밍 중에도 끝난 값부터 읽을 수 있고 출력 상한에 잘려도 앞의 값은 남는다.
 *
 * 단축어 버튼 묶음(buttons)과 HTML 디자인(template, lib/status-template.ts)은 화면에만 쓰고 프롬프트에는 넣지 않는다.
 *
 * 값은 답변 하나에 모두 합쳐 300자까지만 읽는다(넘는 몫은 자른다). 다 쓴 태그는 본문 글자 수에 들어가지 않는다
 * (글자 수에서 빼는 토큰은 출력 상한에 더 열어 둔 몫까지만, lib/ai/status-window-budget.ts). 형식이 깨진 태그 줄은 화면에서는 가리고 글자 수에는 본문으로 센다.
 */

/** 모델이 쓰는 태그 이름 */
export const STATUS_WINDOW_TAG = "hud";

export const STATUS_WINDOW_LIMITS = {
  title: 20,
  /** 항목 수. 2026-12 HTML 디자인과 함께 8개에서 16개로 늘렸다 (값 합계 300자는 그대로라 답변당 원가는 거의 같다) */
  fields: 16,
  label: 12,
  hint: 60,
  initial: 40,
  /** 답변 하나의 값 글자 수 합계 */
  values: 300,
} as const;

export const STATUS_WINDOW_DEFAULT_TITLE = "상태창";

/** 단축어 버튼 묶음 한도 (묶음 수·묶음 이름 글자 수). 묶음마다 넣을 수 있는 단축어는 작품 단축어 수까지다 */
export const STATUS_WINDOW_BUTTON_LIMITS = { groups: 6, label: 12 } as const;

/** 제작 화면·안내에 쓰는 문구 */
export const STATUS_WINDOW_NOTE = `답변마다 AI가 값을 채워요. 값은 모두 합쳐 ${STATUS_WINDOW_LIMITS.values}자까지예요.`;

/** 항목 이름에 쓸 수 없는 글자 (항목 이름이 태그의 속성 이름이 된다. {{user}}·{{char}}도 이름에는 쓰지 않는다) */
export const STATUS_WINDOW_LABEL_FORBIDDEN = /["'=<>\/\\{}]/;

export type ActiveStatusField = {
  id: string;
  label: string;
  /** 태그의 속성 이름 (항목 이름의 띄어쓰기를 _로 바꾼 것) */
  key: string;
  hint: string;
  /** 시작 값. 시작 값 출처(source)가 있고 넘겨받은 시작 설정에 그 값이 있으면 그 값, 아니면 제작자가 적은 값 */
  initial: string;
  /** 시작 값 출처 (없으면 직접 입력) */
  source?: StatusWindowSource;
};

/* ── 시작 값 출처 ──────────────────────────────────────────────────────── */

/** 시작 값 출처 (직접 입력 제외), 제작 화면에 보이는 순서 */
export const STATUS_WINDOW_SOURCES = ["date", "time", "location"] as const satisfies readonly StatusWindowSource[];

/** 제작 화면의 「시작 값」 고르기 이름 */
export const STATUS_WINDOW_SOURCE_LABELS: Record<StatusWindowSource, string> = {
  date: "시작 설정의 날짜",
  time: "시작 설정의 시간",
  location: "시작 설정의 장소",
};

/** 대화를 시작한 시작 설정의 「시작 날짜·시간」·「시작 장소」 (StartingScenario.date·location) */
export type StatusWindowStart = { date?: string | null; location?: string | null };

export function isStatusWindowSource(value: unknown): value is StatusWindowSource {
  return typeof value === "string" && (STATUS_WINDOW_SOURCES as readonly string[]).includes(value);
}

/** 프리셋 항목 이름이면 그 출처를 미리 고른다 (날짜·시간·장소). 아니면 undefined(직접 입력) */
export function suggestedStatusSource(label: string): StatusWindowSource | undefined {
  const key = statusWindowKeyId(label);
  if (key === "날짜") return "date";
  if (key === "시간") return "time";
  if (key === "장소" || key === "위치" || key === "현재위치" || key === "현재장소") return "location";
  return undefined;
}

/** 시간을 나타내는 낱말 (때·시각). 「늦은 밤」「이른 아침」의 꾸밈말은 바로 뒤가 이 낱말일 때만 시간으로 본다 */
const TIME_WORD = "오전|오후|새벽|아침|점심|정오|한낮|낮|저녁|밤|한밤|한밤중|심야|자정|해질녘|해질무렵|동틀녘|새벽녘|아침나절|저녁나절|a\\.?m\\.?|p\\.?m\\.?";
const TIME_TOKEN = new RegExp(
  `^(?:(?:${TIME_WORD})|\\d{1,2}(?::\\d{2}){1,2}|\\d{1,2}시(?:\\d{1,2}분|반)?|\\d{1,2}분|반)(?:쯤|경|께|무렵|즈음)?$`,
  "i",
);
const TIME_MODIFIER = /^(?:늦은|이른)$/;
/** 낱말 끝에 붙은 문장 부호 (「정오,」 「3일·」) */
const EDGE_PUNCT = /^[,·.\-–—/]+|[,·.\-–—/]+$/g;

const bare = (token: string) => token.replace(EDGE_PUNCT, "");

/**
 * 시작 설정의 「시작 날짜·시간」 한 칸을 날짜 부분과 시간 부분으로 나눈다 (예: '12월 3일 정오' → '12월 3일' / '정오').
 * 띄어 쓴 낱말 중 시간을 나타내는 낱말이 이어진 첫 덩어리(오전·오후·정오·저녁·4시·16:00 …)를 시간으로, 나머지를 날짜로 본다.
 * 시간 낱말이 없으면 모두 날짜이고 시간은 빈 글, 시간만 적었으면 날짜가 빈 글이다.
 */
export function splitStartDateTime(value: string | null | undefined): { date: string; time: string } {
  const tokens = (value ?? "").trim().split(/\s+/).filter(Boolean);
  const isTime = (i: number): boolean =>
    i < tokens.length && (TIME_TOKEN.test(bare(tokens[i])) || (TIME_MODIFIER.test(bare(tokens[i])) && isTime(i + 1)));
  const start = tokens.findIndex((_, i) => isTime(i));
  if (start < 0) return { date: tokens.join(" "), time: "" };
  let end = start;
  while (end < tokens.length && isTime(end)) end++;
  const join = (list: string[]) => bare(list.join(" ").trim());
  return { date: join([...tokens.slice(0, start), ...tokens.slice(end)]), time: join(tokens.slice(start, end)) };
}

/** 시작 설정에서 읽은 시작 값 (없으면 빈 글) */
export function statusWindowStartValue(source: StatusWindowSource | undefined, start: StatusWindowStart | null | undefined): string {
  if (!source || !start) return "";
  if (source === "location") return (start.location ?? "").trim();
  const split = splitStartDateTime(start.date);
  return source === "date" ? split.date : split.time;
}

/** 켜져 있고 쓸 수 있는 항목이 하나라도 있는 상태창 */
export type ActiveStatusWindow = { title: string; fields: ActiveStatusField[]; gameLimits?: StatusWindowConfig["gameLimits"] };

/** 항목 ID → 값 */
export type StatusWindowValues = Record<string, string>;

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** 항목 이름 → 태그 속성 이름 */
export function statusWindowKey(label: string) {
  return label
    .trim()
    .replace(new RegExp(STATUS_WINDOW_LABEL_FORBIDDEN.source, "g"), "")
    .replace(/\s+/g, "_");
}

/** 속성 이름 비교용: 대소문자·띄어쓰기·밑줄·가운뎃점 차이는 같은 이름으로 본다 (모델이 '현재 위치'를 '현재위치'로 써도 읽는다) */
export function statusWindowKeyId(key: string) {
  return key
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s_\-·.:]+/g, "");
}

/** 값 정리: 줄바꿈·겹친 공백을 한 칸으로, 모델이 따옴표 대신 쓴 HTML 문자 참조는 글자로 */
function cleanValue(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 저장된 설정에서 실제로 쓸 상태창. 꺼져 있거나 이름 있는 항목이 없으면 null (프롬프트·화면이 상태창 없는 캐릭터와 같아진다).
 * 저장 검증(lib/validation/status-window.ts)을 거치지 않은 값이 와도 쓸 수 있는 항목만 고른다.
 * fill: 값 규칙·시작 값의 {{user}}·{{char}}를 이름으로 바꾸는 함수 (없으면 그대로)
 * start: 대화를 시작한 시작 설정의 날짜·시간·장소. 시작 값 출처를 정한 항목은 그 값이 있으면 그 값을 시작 값으로 쓴다
 *   (첫 장면 태그·첫 화면 패널·채팅 테스트·제작 화면 미리보기가 모두 이 함수로 시작 값을 정한다).
 */
export function activeStatusWindow(
  config: StatusWindowConfig | null | undefined,
  fill: (value: string) => string = (value) => value,
  start?: StatusWindowStart | null,
): ActiveStatusWindow | null {
  if (!config?.enabled || !Array.isArray(config.fields)) return null;
  const keys = new Set<string>();
  const ids = new Set<string>();
  const fields: ActiveStatusField[] = [];
  for (const field of config.fields.slice(0, STATUS_WINDOW_LIMITS.fields)) {
    if (!field || typeof field.id !== "string" || !field.id) continue;
    const label = text(field.label).trim();
    const key = statusWindowKey(label);
    const keyId = statusWindowKeyId(key);
    if (!keyId || keys.has(keyId) || ids.has(field.id)) continue;
    keys.add(keyId);
    ids.add(field.id);
    const source = isStatusWindowSource(field.source) ? field.source : undefined;
    const fromStart = cleanValue(fill(statusWindowStartValue(source, start)));
    fields.push({
      id: field.id,
      label,
      key,
      hint: cleanValue(fill(text(field.hint))),
      initial: fromStart || cleanValue(fill(text(field.initial))),
      ...(source ? { source } : {}),
    });
  }
  if (!fields.length) return null;
  return { title: text(config.title).trim() || STATUS_WINDOW_DEFAULT_TITLE, fields, ...(config.gameLimits ? { gameLimits: config.gameLimits } : {}) };
}

/* ── 태그 읽기 ─────────────────────────────────────────────────────────── */

const THINK_RE = /<think>[\s\S]*?(<\/think>|$)/gi;
/** 태그 시작: <hud 뒤가 공백·/·>·끝일 때만 (<hudson> 같은 다른 글자는 태그가 아니다) */
const OPEN_RE = /<hud(?![^\s/>])/gi;
/** 속성 이름에 쓸 수 있는 글자 (공백·따옴표·=·<>·/ 제외) */
const KEY_CHAR = `[^\\s="'<>\\/]`;
const KEY = `${KEY_CHAR}+`;
/** 속성 하나: 이름="값" (값은 한 줄, 큰따옴표 없음). 속성 사이 줄바꿈은 허용한다 */
const ATTR_RE = new RegExp(`\\s+(${KEY})\\s*=\\s*"([^"\\n]*)"`, "y");
const CLOSE_RE = /\s*\/?>(?:\s*<\/hud\s*>)?/iy;
/** 아직 쓰는 중인 태그의 뒷부분 (같은 줄): 속성 이름·=·열린 따옴표까지, 또는 닫는 / */
const PARTIAL_LINE_RE = new RegExp(`^[ \\t]*(?:\\/|${KEY_CHAR}*[ \\t]*=?[ \\t]*(?:"[^"\\n]*)?)$`);
/** 아직 쓰는 중인 태그의 뒷부분 (줄을 바꿔 쓰는 경우): 공백뿐이거나 이름= 까지 온 것만 (다음 줄의 본문 낱말과 구분한다) */
const PARTIAL_NEXT_RE = new RegExp(`^\\s*(?:${KEY}\\s*=\\s*(?:"[^"\\n]*)?)?$`);
/** 닫는 태그(</hud>)를 쓰는 중 */
const PARTIAL_END_RE = /^[ \t]*<(?:\/(?:h(?:u(?:d)?)?)?)?$/i;
/** 형식이 깨진 태그에서 건질 속성: 작은따옴표·둥근 따옴표·따옴표 없는 값도 읽는다 */
const LOOSE_ATTR_RE = new RegExp(`(${KEY})\\s*=\\s*(?:"([^"\\n]*)"|'([^'\\n]*)'|“([^”\\n]*)”|([^\\s"'<>\\/]+))`, "g");
/** 줄 첫머리에서 태그를 막 쓰기 시작한 꼬리 (<, <h, <hu) */
const HEAD_RE = /(?:^|\n)([ \t]*<(?:h(?:u)?)?)$/i;
const FENCE_OPEN_RE = /(?:^|\n)([ \t]*```[^\n`]*\r?\n)$/;
const FENCE_CLOSE_RE = /^[ \t]*```[ \t]*(?:\r?\n|$)/;
/** 닫는 울타리를 쓰는 중 (스트리밍) */
const FENCE_CLOSING_RE = /^[ \t]*`{0,2}$/;
const FENCE_LINE_RE = /^[ \t]*```/gm;

type Attr = [key: string, value: string];
type Found = { start: number; end: number; tag: string; complete: boolean; attrs: Attr[] };

function lineEndFrom(source: string, from: number) {
  const at = source.indexOf("\n", from);
  return at < 0 ? source.length : at;
}

/** 본문에서 상태창 태그가 차지한 구간들 (앞에서부터, 겹치지 않는다) */
function scan(source: string): Found[] {
  const found: Found[] = [];
  for (const match of source.matchAll(OPEN_RE)) {
    const open = match.index;
    if (found.length && open < found[found.length - 1].end) continue;
    let pos = open + match[0].length;
    const attrs: Attr[] = [];
    for (;;) {
      ATTR_RE.lastIndex = pos;
      const attr = ATTR_RE.exec(source);
      if (!attr) break;
      attrs.push([attr[1], attr[2]]);
      pos = ATTR_RE.lastIndex;
    }
    CLOSE_RE.lastIndex = pos;
    let tagEnd: number;
    let complete = false;
    if (CLOSE_RE.exec(source)) {
      tagEnd = CLOSE_RE.lastIndex;
      complete = true;
      // 닫는 태그를 쓰는 중이면 그 꼬리까지 가린다.
      if (PARTIAL_END_RE.test(source.slice(tagEnd))) tagEnd = source.length;
    } else {
      const rest = source.slice(pos);
      if (PARTIAL_LINE_RE.test(rest) || PARTIAL_NEXT_RE.test(rest)) {
        // 스트리밍 중 아직 닫히지 않은 태그: 끝까지 가린다.
        tagEnd = source.length;
      } else {
        // 형식이 깨진 태그: 그 줄의 첫 > 까지(없으면 줄 끝까지) 빼고, 읽을 수 있는 속성만 건진다.
        const lineEnd = lineEndFrom(source, pos);
        const close = source.indexOf(">", pos);
        tagEnd = close >= 0 && close < lineEnd ? close + 1 : lineEnd;
        for (const loose of source.slice(pos, tagEnd).matchAll(LOOSE_ATTR_RE)) {
          attrs.push([loose[1], loose[2] ?? loose[3] ?? loose[4] ?? loose[5] ?? ""]);
        }
      }
    }

    let start = open;
    let end = tagEnd;
    let lineStart = open;
    while (lineStart > 0 && (source[lineStart - 1] === " " || source[lineStart - 1] === "\t")) lineStart--;
    if (lineStart === 0 || source[lineStart - 1] === "\n") {
      // 태그가 줄 첫머리에 있으면 들여쓰기와 그 줄의 줄바꿈까지 뺀다.
      start = lineStart;
      while (end < source.length && (source[end] === " " || source[end] === "\t")) end++;
      if (source[end] === "\r" && source[end + 1] === "\n") end += 2;
      else if (source[end] === "\n") end++;
      // 모델이 태그만 코드 블록(```)으로 감쌌으면 울타리까지 뺀다. 닫는 울타리가 아직 오지 않았어도(스트리밍) 여는 울타리를 가린다.
      // 바로 앞 울타리가 제작자 상태창 같은 다른 코드 블록을 닫는 줄이면(앞의 울타리 수가 짝수) 건드리지 않는다.
      const before = source.slice(0, start);
      const fence = FENCE_OPEN_RE.exec(before);
      if (fence && (before.match(FENCE_LINE_RE)?.length ?? 0) % 2 === 1) {
        const after = source.slice(end);
        const closing = FENCE_CLOSE_RE.exec(after);
        if (closing) {
          start -= fence[1].length;
          end += closing[0].length;
        } else if (FENCE_CLOSING_RE.test(after)) {
          start -= fence[1].length;
          end = source.length;
        }
      }
    }
    found.push({ start, end, tag: source.slice(open, tagEnd), complete, attrs });
  }
  // 줄 첫머리에서 태그 이름을 쓰는 중인 꼬리
  const head = HEAD_RE.exec(source);
  if (head && (!found.length || found[found.length - 1].end <= source.length - head[1].length)) {
    found.push({ start: source.length - head[1].length, end: source.length, tag: "", complete: false, attrs: [] });
  }
  return found;
}

/**
 * 본문에서 상태창 태그를 떼어 낸다 (parseAssistantText가 부른다). 상태창을 켠 작품의 답변에만 쓴다(withoutStatusWindow).
 * 스트리밍 중 아직 닫히지 않은 태그·형식이 깨진 태그도 가려 태그 글자가 화면에 비치지 않게 한다.
 * completeOnly: 다 쓴(형식에 맞게 닫힌) 태그만 뺀다. 차감 정산용으로, 깨진 태그 줄이 긴 본문을 통째로 빼지 못하게 한다.
 * attrs는 태그에서 읽은 속성(쓴 순서), chars는 뺀 태그 글자 수(출력 토큰에서 상태창 몫을 뺄 때 쓴다).
 */
export function stripStatusWindow(
  source: string,
  options: { completeOnly?: boolean } = {},
): { text: string; attrs: Attr[]; chars: number; tags: string[] } {
  if (!source.includes("<")) return { text: source, attrs: [], chars: 0, tags: [] };
  const scanned = scan(source);
  const found = options.completeOnly ? scanned.filter((piece) => piece.complete) : scanned;
  if (!found.length) return { text: source, attrs: [], chars: 0, tags: [] };
  let out = "";
  let last = 0;
  found.forEach((piece, index) => {
    const kept = source.slice(last, piece.start);
    out += index === 0 ? kept : joinAfterCut(out, kept);
    last = piece.end;
  });
  const tail = source.slice(last);
  out = tail.trim() ? out + joinAfterCut(out, tail) : out.trimEnd();
  return {
    text: out,
    attrs: found.flatMap((piece) => piece.attrs),
    chars: found.reduce((sum, piece) => sum + piece.tag.length, 0),
    tags: found.filter((piece) => piece.complete).map((piece) => piece.tag),
  };
}

/** 태그를 뺀 자리에 빈 줄이 겹치지 않게 한다 (앞이 빈 줄로 끝나면 뒤의 빈 줄은 버린다) */
function joinAfterCut(before: string, next: string) {
  return !before || /\n[ \t]*\n$/.test(before) ? next.replace(/^(?:[ \t]*\r?\n)+/, "") : next;
}

/** 값 글자 수 합계를 상한에 맞춘다 (항목 순서대로 채우고, 넘는 값은 …로 줄인다). 값이 없으면 undefined */
function capValues(window: ActiveStatusWindow, got: ReadonlyMap<string, string>): StatusWindowValues | undefined {
  let left: number = STATUS_WINDOW_LIMITS.values;
  const entries: [string, string][] = [];
  for (const field of window.fields) {
    const value = got.get(field.id);
    if (!value || left <= 0) continue;
    const chars = [...value];
    const kept = chars.length > left ? `${chars.slice(0, left - 1).join("").trimEnd()}…` : value;
    left -= [...kept].length;
    entries.push([field.id, kept]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}

/**
 * 답변 원문에서 상태창 값을 읽는다 (항목 ID → 값). 정해 둔 항목만 남기고 값마다 앞뒤 공백을 떼며 합계 300자를 지킨다.
 * 태그가 없거나 읽을 값이 없으면 undefined. 답변에 없는 항목은 넣지 않는다(화면이 이전 값을 이어 보여 준다).
 * 태그를 두 번 썼으면 뒤의 값을 쓴다.
 */
export function readStatusWindow(raw: string, window: ActiveStatusWindow | null | undefined): StatusWindowValues | undefined {
  if (!window || !raw.includes("<")) return undefined;
  // 게임은 거래 도중 끊긴 태그에서 소지품만 바뀌거나 보상만 적용되지 않도록 닫힌 태그만 읽는다.
  // 일반 상태창은 이전처럼 생성 중에도 완성된 속성부터 표시한다.
  const { attrs } = stripStatusWindow(raw.replace(THINK_RE, ""), { completeOnly: Boolean(window.gameLimits) });
  if (!attrs.length) return undefined;
  const byKey = new Map(window.fields.map((field) => [statusWindowKeyId(field.key), field]));
  const byId = new Map(window.fields.map((field) => [field.id, field]));
  const got = new Map<string, string>();
  for (const [key, rawValue] of attrs) {
    const field = byKey.get(statusWindowKeyId(key)) ?? (window.gameLimits ? undefined : byId.get(key));
    const value = cleanValue(rawValue);
    if (field && value) got.set(field.id, value);
  }
  if (window.gameLimits) normalizeGameValues(got, window.gameLimits);
  return capValues(window, got);
}

/** 상태창을 켠 작품이면 태그를 뺀 글, 아니면 받은 글 그대로 (요약·추천 답장·로어북 검색처럼 본문만 쓰는 곳) */
export function withoutStatusWindow(text: string, enabled: boolean) {
  return enabled ? stripStatusWindow(text).text : text;
}

/** 답변 원문에서 다 쓴 상태창 태그가 차지한 글자 수 (생각 블록 제외). 형식이 깨진 태그는 세지 않는다(차감에서 본문으로 센다) */
export function statusWindowChars(raw: string) {
  return raw.includes("<") ? stripStatusWindow(raw.replace(THINK_RE, ""), { completeOnly: true }).chars : 0;
}

/** 첫 장면에 보여 줄 시작 값 (제작자가 적은 것만) */
export function initialStatusWindow(window: ActiveStatusWindow): StatusWindowValues {
  return capValues(window, new Map(window.fields.map((field) => [field.id, field.initial]))) ?? {};
}

/**
 * 지금 화면에 보여 줄 값. 시작 값에서 출발해 답변 순서대로 덮어쓴다.
 * 답변이 태그를 빼먹었거나 일부 항목만 썼으면 그 항목은 이전 값을 그대로 이어 보여 준다.
 * states: 지금 갈래에서 보이는 캐릭터 답변들의 값 (오래된 것부터, readStatusWindow 결과)
 */
export function carryStatusWindow(window: ActiveStatusWindow, states: readonly (StatusWindowValues | null | undefined)[]): StatusWindowValues {
  const current = new Map(Object.entries(initialStatusWindow(window)));
  for (const state of states) {
    if (!state) continue;
    for (const field of window.fields) {
      const value = Object.hasOwn(state, field.id) ? state[field.id] : undefined;
      if (typeof value === "string" && value) current.set(field.id, value);
    }
  }
  return Object.fromEntries(window.fields.flatMap((field) => (current.has(field.id) ? [[field.id, current.get(field.id)!]] : [])));
}

/**
 * 지금 갈래의 캐릭터 답변 원문들(오래된 것부터)로 화면에 보여 줄 값을 만든다. 결과는 carryStatusWindow와 같다.
 * 화면은 스트리밍 조각마다 다시 계산하므로, 최근 답변부터 거슬러 올라가 모든 항목의 값을 찾으면 멈춘다(대개 마지막 답변 하나만 읽는다).
 */
export function currentStatusWindow(window: ActiveStatusWindow, replies: readonly string[]): StatusWindowValues {
  const found = new Map<string, string>();
  for (let i = replies.length - 1; i >= 0 && found.size < window.fields.length; i--) {
    const state = readStatusWindow(replies[i], window);
    if (!state) continue;
    for (const field of window.fields) {
      if (!found.has(field.id) && state[field.id]) found.set(field.id, state[field.id]);
    }
  }
  if (found.size < window.fields.length) {
    const initial = initialStatusWindow(window);
    for (const field of window.fields) {
      if (!found.has(field.id) && initial[field.id]) found.set(field.id, initial[field.id]);
    }
  }
  return Object.fromEntries(window.fields.flatMap((field) => (found.has(field.id) ? [[field.id, found.get(field.id)!]] : [])));
}

/**
 * 답변을 고칠 때 원래 답변의 상태창 태그를 고친 글 끝에 다시 붙인다 (수정 창에는 본문만 보이므로 그대로 두면 태그가 사라진다).
 * 고친 글에 이미 태그가 있으면 그대로 둔다.
 */
export function keepStatusWindow(edited: string, original: string) {
  if (!original.includes("<") || stripStatusWindow(edited).attrs.length) return edited;
  const tag = stripStatusWindow(original.replace(THINK_RE, "")).tags.at(-1);
  return tag ? `${edited.trimEnd()}\n${tag}` : edited;
}

/* ── 프롬프트 ──────────────────────────────────────────────────────────── */

const attrValue = (value: string) => value.replaceAll('"', "'").replace(/\s+/g, " ").trim();

/** 태그 한 줄. values가 없으면 값 자리에 …를 넣은 견본, 있으면 값이 있는 항목만 넣는다(하나도 없으면 빈 문자열) */
export function statusWindowTag(window: ActiveStatusWindow, values?: StatusWindowValues) {
  const attrs = window.fields.flatMap((field) => {
    if (!values) return [`${field.key}="…"`];
    const value = Object.hasOwn(values, field.id) ? attrValue(values[field.id]) : "";
    return value ? [`${field.key}="${value}"`] : [];
  });
  return attrs.length ? `<${STATUS_WINDOW_TAG} ${attrs.join(" ")}/>` : "";
}

/** 다음 턴의 AI도 독자가 본 수치와 레벨에서 이어 가게 한다. 원본·다른 갈래·사용자 메시지는 건드리지 않는다. */
export function normalizedGameHistory<T extends { role: string; content: string }>(turns: T[], config: StatusWindowConfig) {
  const window = activeStatusWindow(config);
  if (!window?.gameLimits) return turns;
  const state = initialStatusWindow(window);
  return turns.map(turn => {
    if (turn.role !== "assistant") return turn;
    Object.assign(state, readStatusWindow(turn.content, window));
    return { ...turn, content: `${stripStatusWindow(turn.content).text.trimEnd()}\n${statusWindowTag(window, state)}` };
  });
}

/**
 * 시스템 프롬프트 '# 출력 형식'에 넣는 지시 한 줄. 상태창이 꺼져 있으면 빈 문자열이라 프롬프트가 글자 그대로 이전과 같다.
 * 설정이 바뀌지 않는 한 늘 같은 글이라 프롬프트 캐시를 깨지 않는다.
 */
export function statusWindowRule(config: StatusWindowConfig | null | undefined, fill?: (value: string) => string) {
  const window = activeStatusWindow(config, fill);
  if (!window) return "";
  const hints = window.fields.filter((field) => field.hint).map((field) => `${field.key}=${field.hint}`);
  return [
    `- 답변 맨 끝에 줄을 바꿔 고정 상태창 태그를 한 줄로 하나만 쓴다: ${statusWindowTag(window)}`,
    `속성은 이 ${window.fields.length}개를 이 이름·순서 그대로 모두 쓰고(번역·추가·생략 금지), 값에는 이 답변이 끝난 시점의 상태를 본문과 같은 언어로 짧게 쓴다.`,
    hints.length ? `값 규칙: ${hints.join("; ")}.` : "",
    `값은 모두 합쳐 ${STATUS_WINDOW_LIMITS.values}자 이내로 쓰고 큰따옴표와 줄바꿈을 넣지 않는다.`,
    "바뀌지 않은 값은 직전 답변의 값을 그대로 다시 쓰고, 바뀐 값은 이야기 흐름에 맞게 이어 간다.",
    "이 태그는 화면의 상태창에만 표시되므로 본문 분량에 세지 않고, 코드 블록(```)으로 감싸지 않는다.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** 마지막 사용자 턴 뒤 형식 리마인더에 넣는 짧은 문구 (꺼져 있으면 빈 문자열) */
export function statusWindowReminder(config: StatusWindowConfig | null | undefined) {
  const window = activeStatusWindow(config);
  return window ? `답변 맨 끝 줄에 ${statusWindowTag(window)} 태그(값은 합쳐 ${STATUS_WINDOW_LIMITS.values}자 이내)` : "";
}

/**
 * 모델 입력의 첫 장면 끝에 시작 값 태그를 붙인다 (저장하지 않는다). 모델이 기록의 형식을 따라 하고, 시작 날짜·시간 같은 값을 첫 답변부터 안다.
 * 꺼져 있거나 시작 값이 하나도 없으면 첫 장면을 그대로 돌려준다.
 * start: 그 방의 시작 설정 (시작 값 출처를 정한 항목이 그 날짜·시간·장소를 쓴다, activeStatusWindow)
 */
export function withStatusWindowOpening(
  opening: string,
  config: StatusWindowConfig | null | undefined,
  fill?: (value: string) => string,
  start?: StatusWindowStart | null,
) {
  const window = opening ? activeStatusWindow(config, fill, start) : null;
  const tag = window ? statusWindowTag(window, initialStatusWindow(window)) : "";
  return tag ? `${opening}\n${tag}` : opening;
}

/**
 * 출력 상한에 더 열어 둘 글자 수: 값 300자 + 속성 이름 + 태그 기호. 꺼져 있으면 0.
 * 태그는 답변 맨 끝에 오므로 여유가 없으면 가장 먼저 잘린다. 이 몫은 차감에 세지 않는다.
 */
export function statusWindowReserveChars(config: StatusWindowConfig | null | undefined) {
  const window = activeStatusWindow(config);
  if (!window) return 0;
  return STATUS_WINDOW_LIMITS.values + window.fields.reduce((sum, field) => sum + field.key.length + 4, 0) + STATUS_WINDOW_TAG.length + 4;
}

/* ── 화면: 단축어 버튼·HTML 디자인 ─────────────────────────────────────── */

/** 화면에 보여 줄 단축어 버튼 묶음 (지금 있는 이 작품 단축어만) */
export type StatusWindowButtons = { id: string; label: string; commands: { id: string; name: string; description: string }[] }[];

/** 대화 화면·채팅 테스트·제작 화면 미리보기가 그리는 상태창: 항목에 단축어 버튼 묶음과 정리한 HTML 디자인을 더한 것 */
export type StatusWindowDisplay = ActiveStatusWindow & {
  buttons?: StatusWindowButtons;
  /** 허용한 것만 남긴 디자인 트리 ({{char}}·{{user}}는 이미 이름으로 바꿨고, 항목 값 자리는 그릴 때 채운다) */
  design?: StatusTemplateNode[];
};

/** 트리의 글·속성에서 {{char}}·{{user}}만 바꾼다 (트리를 다시 읽지 않으므로 이름에 든 꺾쇠는 글자 그대로다) */
function fillNames(nodes: StatusTemplateNode[], fill: (value: string) => string): StatusTemplateNode[] {
  const NAME_RE = /\{\{\s*(?:char|user)\s*\}\}/i;
  const one = (value: string) => (NAME_RE.test(value) ? fill(value) : value);
  return nodes.map((node) => {
    if (typeof node === "string") return one(node);
    const a = node.a
      ? {
          ...node.a,
          ...(node.a.title ? { title: one(node.a.title) } : {}),
          ...(node.a.label ? { label: one(node.a.label) } : {}),
          ...(node.a.tab ? { tab: one(node.a.tab) } : {}),
        }
      : undefined;
    return { ...node, ...(a ? { a } : {}), ...(node.c ? { c: fillNames(node.c, fill) } : {}) };
  });
}

/**
 * 화면에 그릴 상태창 (activeStatusWindow + 단축어 버튼 + HTML 디자인). 꺼져 있거나 항목이 없으면 null.
 * commands: 이 작품의 지금 단축어 (creatorCommands). 묶음에 넣었다가 지운 단축어는 빼고, 비게 된 묶음도 뺀다.
 * 디자인은 여기서 한 번 읽어 트리로 보낸다(브라우저는 정리한 트리만 받는다).
 */
export function statusWindowDisplay(
  config: StatusWindowConfig | null | undefined,
  options: {
    fill?: (value: string) => string;
    start?: StatusWindowStart | null;
    commands?: readonly { id: string; name: string; description?: string }[];
  } = {},
): StatusWindowDisplay | null {
  const window = activeStatusWindow(config, options.fill, options.start);
  if (!window || !config) return null;
  // 화면에 보이는 제작자 글(제목·버튼 묶음 이름·단축어 설명)도 이름 자리를 채운다. 항목 이름은 {} 를 못 써 그대로다.
  const fill = options.fill ?? ((value: string) => value);
  const byId = new Map((options.commands ?? []).map((c) => [c.id, c]));
  const buttons: StatusWindowButtons = [];
  for (const group of Array.isArray(config.buttons) ? config.buttons.slice(0, STATUS_WINDOW_BUTTON_LIMITS.groups) : []) {
    if (!group || typeof group.id !== "string" || !Array.isArray(group.commands)) continue;
    const seen = new Set<string>();
    const commands = group.commands.flatMap((id) => {
      const found = typeof id === "string" && !seen.has(id) ? byId.get(id) : undefined;
      if (!found) return [];
      seen.add(id);
      return [{ id: found.id, name: found.name, description: fill(found.description ?? "") }];
    });
    if (commands.length) buttons.push({ id: group.id, label: fill(text(group.label).trim().slice(0, STATUS_WINDOW_BUTTON_LIMITS.label)), commands });
  }
  const template = text(config.template).trim();
  const design = template ? parseStatusTemplate(template).nodes : [];
  return {
    ...window,
    title: fill(window.title),
    ...(buttons.length ? { buttons } : {}),
    ...(design.length ? { design: options.fill ? fillNames(design, options.fill) : design } : {}),
  };
}
