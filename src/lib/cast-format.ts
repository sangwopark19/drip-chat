import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { castFaceImage } from "@/lib/cast-assets";
import { READER_WORD } from "@/lib/reader-word";

/*
 * 인물 카드가 답변 글에 남기는 두 가지 표시 (서버·클라이언트 공용, 순수 함수).
 *
 *   <status date="…" location="…" emotion="…" cast="민재,서윤"/>     ← 지금 장면에 있는 인물 (다음 턴에 그 카드를 이어서 불러온다)
 *   @민재@ "어디 가?" *가방을 든다.*                                  ← 대사 앞 화자 표시
 *
 * 화자 표시를 @이름@ 으로 정한 까닭:
 * - `이름: "대사"`는 지문·상태창의 `시간: …`·`장소: …`와 구분되지 않아 이름 목록 없이는 읽을 수 없다(카드에 없는 조연이 빠진다).
 * - `[이름]`은 제작자들이 상태창·선택지에 쓰는 대괄호, 마크다운 링크와 겹친다.
 * - @이름@ 은 본문에 거의 나오지 않는 글자 한 쌍이라 대사 바로 앞에 쓰면 이름 목록 없이도 읽히고(조연 포함), 줄 앞이든 지문 뒤든
 *   같은 규칙으로 읽으며, 대사마다 붙여도 두세 토큰이다. 제니트 다인캐 작품이 쓰는 표기와 같아 옮겨 오는 제작자가 프롬프트를 고치지 않아도 된다.
 *   본문의 다른 골뱅이(@아이디, 메일 주소)와 헷갈리지 않게 읽는 조건은 marksIn에 적었다.
 * 표시가 없는 글은 화자 없는 조각으로 돌려준다. AI 답변과 제작자가 쓴 첫 대사는 기본 화자 규칙이 다르다.
 */

type Named = Pick<CastMember, "name" | "aliases">;

/**
 * 이름·별명에 쓸 수 없는 글자: 상태 태그 속성(")·cast 구분자(, ;)·화자 표시(@ 와 그 안에 담지 못하는 * “ ”)·태그(<>)·줄바꿈을 깨뜨린다.
 * 입력칸은 cleanCastName으로 치는 대로 빼고, 저장 검사(castProblems)와 AI 후보 정리가 같은 식을 쓴다.
 */
export const CAST_NAME_FORBIDDEN = /["“”@,，、;*<>\n\r\t]/;

/** 이름·별명 비교 키 (대소문자·앞뒤 공백 무시) */
export function castKey(value: string) {
  return value.normalize("NFC").trim().toLowerCase();
}

/** 이름이나 별명이 같은 인물. 이름이 먼저다 (다른 인물의 별명과 겹치지 않게 저장 때 막는다) */
export function findCastMember<T extends Named>(cast: readonly T[], name: string): T | undefined {
  const key = castKey(name);
  if (!key) return undefined;
  return cast.find((m) => castKey(m.name) === key) ?? cast.find((m) => m.aliases.some((a) => castKey(a) === key));
}

const CAST_ATTR_MAX = 20;
const NONE_WORDS = new Set(["없음", "none", "-", "…", "..."]);

/** 상태 태그 cast 값에서 '장면에 아무도 없음'으로 읽는 말인가. 이런 이름·별명은 장면 인물로 읽히지 않으므로 저장 때 막는다 */
export function isCastNoneWord(value: string) {
  return NONE_WORDS.has(castKey(value));
}

/** 상태 태그 cast 값("민재, 서윤")을 이름 목록으로. 빈 값·'없음'은 빈 목록 */
export function splitCastAttr(value: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const part of value.split(/[,，、;]/)) {
    const name = part.trim();
    const key = castKey(name);
    if (!key || NONE_WORDS.has(key) || seen.has(key)) continue;
    seen.add(key);
    names.push(name.slice(0, 40));
    if (names.length >= CAST_ATTR_MAX) break;
  }
  return names;
}

/** 모델이 쓴 이름(별명일 수도 있다)을 명단의 공식 이름으로 맞춘다. 명단에 없는 이름은 버리고 명단 순서로 돌려준다 */
export function canonicalCastNames(names: readonly string[], cast: readonly Named[]): string[] {
  const present = new Set(names.map((n) => findCastMember(cast, n)).filter((m) => m !== undefined));
  return cast.filter((m) => present.has(m)).map((m) => m.name);
}

const CAST_NAME_FORBIDDEN_ALL = new RegExp(CAST_NAME_FORBIDDEN.source, "g");

/** 이름·별명 입력칸: 쓸 수 없는 글자를 치는 대로 뺀다 */
export function cleanCastName(raw: string) {
  return raw.replace(CAST_NAME_FORBIDDEN_ALL, "");
}

/** 상태 태그 cast 값 */
export function castAttr(names: readonly string[]) {
  return names.map((n) => n.replace(CAST_NAME_FORBIDDEN_ALL, "").trim()).filter(Boolean).join(",");
}

/** 카드 본문(인물 설정·말투·관계와 호칭) 글자 수. 제작 화면의 글자 수·저장 한도와 턴 예산이 같은 값을 쓴다 */
export function castCardChars(member: Pick<CastMember, "profile" | "speech" | "relations">) {
  return member.profile.trim().length + member.speech.trim().length + member.relations.trim().length;
}

/** 시작 설정이 정한 시작 장면 인물(명단 순서)과 첫 대사 화자. 화자는 장면 인물에 늘 포함한다 */
export function openingCast<T extends Pick<CastMember, "id">>(
  scenario: Pick<StartingScenario, "castIds" | "firstSpeakerId"> | null | undefined,
  cast: readonly T[],
): { members: T[]; speaker?: T } {
  const speaker = scenario?.firstSpeakerId ? cast.find((m) => m.id === scenario.firstSpeakerId) : undefined;
  const ids = new Set(scenario?.castIds ?? []);
  if (speaker) ids.add(speaker.id);
  return { members: cast.filter((m) => ids.has(m.id)), ...(speaker ? { speaker } : {}) };
}

/**
 * 시작 상황 탭 「첫 대사 화자」로 고를 수 있는 인물: 그 시작 설정의 시작 장면 등장인물 중 이름 있는 인물 카드(명단 순서).
 * 캐릭터 본인(화자를 정하지 않음)은 늘 고를 수 있다. 첫 대사 화자는 장면 인물에 늘 들어 있어(openingCast) 고른 화자도 목록에 남고,
 * 장면에서 빼면 화자도 함께 비운다(제작 화면). 저장할 때는 지워진 인물 카드를 가리키는 화자만 뺀다(pruneDraft).
 */
export function firstSpeakerOptions<T extends Pick<CastMember, "id" | "name">>(
  scenario: Pick<StartingScenario, "castIds" | "firstSpeakerId"> | null | undefined,
  cast: readonly T[],
): T[] {
  return openingCast(scenario, cast).members.filter((m) => m.name.trim());
}

/** 캐릭터 소개 화면에 보여 주는 항목: 이름·한 줄 역할·얼굴 이미지 ID뿐이다 (카드 본문·별명·키워드는 제작자 프롬프트라 내보내지 않는다) */
export type PublicCastMember = Pick<CastMember, "id" | "name" | "role" | "imageId">;

export function publicCast(cast: readonly CastMember[] | null | undefined): PublicCastMember[] {
  return (cast ?? [])
    .filter((m) => !m.hideOnProfile && m.name.trim())
    .map(({ id, name, role, imageId }) => ({ id, name, role, ...(imageId ? { imageId } : {}) }));
}

/* ───────── 화자 표시 ───────── */

/** 화자 이름 한도. 카드에 없는 조연 이름도 받으므로 CHARACTER_NAME_MAX보다 넉넉히 둔다 */
const SPEAKER_NAME_MAX = 30;
const SPEAKER_RE_SOURCE = `@([^@\\s"“”<>*][^@\\n"“”<>*]{0,${SPEAKER_NAME_MAX - 1}})@[ \\t]*`;
/** 표시 바로 앞이 글자·숫자면 화자 표시가 아니다 (메일 주소 a@b.com 등) */
const WORD_CHAR = /[\p{L}\p{N}_.]/u;
/** 표시 바로 뒤에 오는 대사의 여는 따옴표 */
const DIALOGUE_OPEN = /^["“'‘「『]/;
const FENCE_RE = /^\s*(```|~~~)/;

/**
 * 화자 표시를 읽을 때 넘기는 명단: 인물 카드(이름·별명)와 캐릭터 본인 이름 (speakerRoster로 만든다).
 * 명단에 있는 이름은 표시 뒤에 지문이 와도, 이름에 공백이 있어도 화자로 읽는다.
 */
export type SpeakerRoster = readonly { name: string; aliases?: readonly string[] }[];

/** 이용자를 가리키는 고정 이름. 이름 없는 독자를 부르는 '당신'도 인물 이름표로 보이지 않게 넣는다 */
const PLAYER_NAMES = ["이용자", "사용자", "유저", "user", READER_WORD];

export function isPlayerSpeaker(speaker: string, userName?: string) {
  const key = castKey(speaker);
  return PLAYER_NAMES.includes(key) || (!!userName && key === castKey(userName));
}

/** 대화방의 명단은 인물 카드가 없어도 캐릭터·페르소나·고정 이용자 표식을 포함한다. */
export function chatRoster(cast: SpeakerRoster | null | undefined, mainName: string, userName: string): SpeakerRoster {
  return [...speakerRoster(cast, mainName), { name: userName, aliases: PLAYER_NAMES }];
}

/** 작품의 화자 명단: 인물 카드와 캐릭터 본인 */
export function speakerRoster(cast: SpeakerRoster | null | undefined, mainName?: string | null): SpeakerRoster {
  return [...(cast ?? []), ...(mainName?.trim() ? [{ name: mainName }] : [])];
}

function rosterKeys(roster: SpeakerRoster | null | undefined, extra?: string) {
  const keys = new Set<string>();
  for (const member of roster ?? []) for (const name of [member.name, ...(member.aliases ?? [])]) keys.add(castKey(name));
  if (extra) keys.add(castKey(extra));
  keys.delete("");
  return keys;
}

type Mark = { index: number; end: number; name: string };

/**
 * 한 줄의 화자 표시.
 * 본문에는 @ 가 표시가 아닌 뜻으로도 나온다(@minjae_01 계정, help@areun.ai). 그래서 골뱅이 한 쌍을 모두 화자로 읽지 않고,
 * - 표시 바로 앞이 글자·숫자가 아니고,
 * - 이름이 명단(known: 이름·별명·캐릭터 본인)에 있거나, 공백 없는 이름 바로 뒤가 대사의 여는 따옴표·줄 끝일 때만 화자 표시로 읽는다
 *   (명단에 없는 조연은 `@점원@ "어서 오세요."`처럼 대사 바로 앞에 쓴 것만 읽는다).
 * 표시가 아닌 골뱅이는 그 한 글자만 건너뛰고 다시 찾는다. 통째로 건너뛰면 닫는 @ 까지 먹어 바로 뒤의 진짜 표시를 놓친다.
 */
function marksIn(line: string, known: ReadonlySet<string>): Mark[] {
  if (!line.includes("@")) return [];
  const marks: Mark[] = [];
  const re = new RegExp(SPEAKER_RE_SOURCE, "g");
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const index = m.index;
    const end = index + m[0].length;
    const name = m[1].trim();
    const rest = line.slice(end);
    const speaker =
      Boolean(name) &&
      !(index > 0 && WORD_CHAR.test(line[index - 1])) &&
      (known.has(castKey(name)) || (!/\s/.test(name) && (!rest.trim() || DIALOGUE_OPEN.test(rest))));
    if (speaker) marks.push({ index, end, name });
    else re.lastIndex = index + 1;
  }
  return marks;
}

/** 대사 앞에 붙이는 화자 표시 */
export function speakerMarker(name: string) {
  return `@${name.replace(/[@\n\r"“”<>*]/g, "").trim().slice(0, SPEAKER_NAME_MAX)}@`;
}

export type SpeakerSegment = {
  /** 이 조각을 말한 인물 이름(모델이 쓴 그대로). 표시가 없는 글이면 없다 */
  speaker?: string;
  /** 화자 표시를 뺀 글 */
  text: string;
};

/**
 * 답변 본문을 화자별 조각으로 나눈다 (말풍선 렌더러용).
 * - 표시는 그 줄 끝(또는 같은 줄의 다음 표시 앞)까지 적용한다. 표시만 있는 줄이면 다음 줄에 적용한다.
 * - 표시가 없는 줄은 화자 없는 조각이고, 이어지는 줄끼리 한 조각으로 묶는다.
 * - 표시가 하나도 없으면 원문을 그대로 화자 없는 조각 하나로 돌려준다(빈 글은 빈 목록).
 * - 코드 블록(```) 안은 읽지 않는다.
 * roster: 작품의 화자 명단(speakerRoster). 넘기지 않으면 대사 바로 앞(따옴표·줄 끝)에 쓴 공백 없는 이름만 읽는다.
 */
export function parseSpeakerMarkers(text: string, roster?: SpeakerRoster | null): SpeakerSegment[] {
  if (!text) return [];
  if (!text.includes("@")) return [{ text }];
  const known = rosterKeys(roster);
  const segments: SpeakerSegment[] = [];
  let plain: string[] = [];
  let pending: string | undefined;
  let fenced = false;
  let found = false;
  const flush = () => {
    const joined = plain.join("\n").replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "");
    if (joined.trim()) segments.push({ text: joined });
    plain = [];
  };
  const speak = (speaker: string, chunk: string) => {
    flush();
    segments.push({ speaker, text: chunk.trim() });
  };
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    const marks = fenced || fence ? [] : marksIn(line, known);
    if (!marks.length) {
      if (pending !== undefined && line.trim() && !fenced && !fence) {
        speak(pending, line);
        pending = undefined;
      } else plain.push(line);
      continue;
    }
    found = true;
    pending = undefined;
    const head = line.slice(0, marks[0].index);
    if (head.trim()) plain.push(head.trimEnd());
    marks.forEach((mark, i) => {
      const chunk = line.slice(mark.end, marks[i + 1]?.index ?? line.length);
      if (chunk.trim()) speak(mark.name, chunk);
      else if (i === marks.length - 1) {
        flush();
        pending = mark.name;
      }
    });
  }
  flush();
  return found ? segments : [{ text }];
}

/** 화자 표시를 뺀 본문 (글자 수 계산·미리보기·소설 모드용). 표시만 있던 줄은 줄째 뺀다. roster는 parseSpeakerMarkers와 같다 */
export function stripSpeakerMarkers(text: string, roster?: SpeakerRoster | null) {
  if (!text.includes("@")) return text;
  const known = rosterKeys(roster);
  let fenced = false;
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    const marks = fenced || fence ? [] : marksIn(line, known);
    if (!marks.length) {
      lines.push(line);
      continue;
    }
    let rest = "";
    let last = 0;
    for (const mark of marks) {
      rest += line.slice(last, mark.index);
      last = mark.end;
    }
    rest += line.slice(last);
    if (rest.trim()) lines.push(rest);
  }
  return lines.join("\n");
}

const QUOTE_RE = /["“「『]/;

/**
 * 글의 대사에 화자 표시를 붙인다 (시작 설정의 '첫 대사 화자').
 * 큰따옴표 대사가 있는 줄마다 첫 따옴표 앞에 붙이고, 따옴표가 하나도 없으면 첫 줄 앞에 붙인다.
 * 제작자가 이미 표시를 적은 줄은 그대로 둔다 (roster: 작품의 화자 명단. 붙이는 이름은 늘 명단에 있는 것으로 본다).
 */
export function withSpeaker(text: string, name: string, roster?: SpeakerRoster | null) {
  const marker = speakerMarker(name);
  if (!text.trim() || marker === "@@") return text;
  const known = rosterKeys(roster, marker.slice(1, -1));
  const lines = text.split("\n");
  if (!lines.some((line) => QUOTE_RE.test(line))) {
    const first = lines.findIndex((line) => line.trim());
    if (first < 0 || marksIn(lines[first], known).length) return text;
    return lines.map((line, i) => (i === first ? `${marker} ${line.trimStart()}` : line)).join("\n");
  }
  let pending = false;
  let fenced = false;
  return lines
    .map((line) => {
      if (FENCE_RE.test(line)) {
        fenced = !fenced;
        pending = false;
        return line;
      }
      if (fenced || !line.trim()) return line;
      const previous = pending;
      const marks = marksIn(line, known);
      const last = marks.at(-1);
      pending = !!last && !line.slice(last.end).trim();
      const at = line.search(QUOTE_RE);
      if (previous || at < 0 || marks.length) return line;
      return `${line.slice(0, at)}${marker} ${line.slice(at)}`;
    })
    .join("\n");
}

/** 대사로 시작하는 줄. 닫는 따옴표 바로 뒤가 글자면 문장 속 인용("출입 금지"라고 적힌…)이라 대사로 보지 않는다 */
const DIALOGUE_LINE_RE = /^([ \t]*)(?=(?:"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』)(?![\p{L}\p{N}]))/u;
/** 누가 한 말인지 적히지 않은 대사의 표시. 이름을 추측하지 않고 자리만 채운다 */
const UNKNOWN_SPEAKER = "미상";

/**
 * 화자 표시 없이 시작하는 대사 줄 앞에 `@미상@`을 붙인다 (모델에 보내는 기록 전용. 저장하거나 화면에 쓰지 않는다).
 * 이미 표시가 있는 줄, 표시만 있는 줄의 다음 줄, 코드 블록 안은 그대로 둔다.
 * 답변 글만 보고 정하므로 같은 답변은 다음 턴에도 같은 글이 되어 앞 대화 재사용을 깨지 않는다.
 */
export function withUnknownSpeakers(text: string) {
  let fenced = false;
  let pending = false;
  return text
    .split("\n")
    .map((line) => {
      const fence = FENCE_RE.test(line);
      if (fence) fenced = !fenced;
      if (fenced || fence || !line.trim()) return line;
      const named = pending;
      pending = /@[ \t]*$/.test(line);
      return named ? line : line.replace(DIALOGUE_LINE_RE, `$1${speakerMarker(UNKNOWN_SPEAKER)} `);
    })
    .join("\n");
}

/** 글 안에 화자 표시가 하나라도 있는지 (코드 블록 안은 보지 않는다). roster는 parseSpeakerMarkers와 같다 */
export function hasSpeakerMarker(text: string, roster?: SpeakerRoster | null) {
  if (!text.includes("@")) return false;
  const known = rosterKeys(roster);
  let fenced = false;
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    if (!fenced && !fence && marksIn(line, known).length) return true;
  }
  return false;
}

/*
 * 말풍선 렌더러용 표시 고정.
 * 렌더러는 마크다운으로 나눈 글 노드를 읽는데, 노드 끝은 줄 끝이 아니다(`@민재@ *지문*`의 글 노드는 "@민재@ "에서 끝난다).
 * 그래서 표시인지는 마크다운으로 나누기 전에 줄 전체로 parseSpeakerMarkers와 같은 규칙(명단 포함)으로 정하고,
 * 표시로 읽힌 골뱅이 쌍만 보이지 않는 경계 글자(사용자 영역 문자)로 바꿔 둔다. 렌더러는 이 경계 글자만 화자로 읽는다.
 * 메일 주소·@아이디처럼 표시가 아닌 골뱅이는 그대로 글자로 남는다.
 */
const MARK_OPEN = "\uE000";
const MARK_CLOSE = "\uE001";
const ENCODED_MARK_RE = /\uE000([^\uE000\uE001\n]*)\uE001[ \t]*/g;
const CODE_SPAN_RE = /(`+)[^`\n]*?\1/g;

/** 줄 안의 인라인 코드(`…`) 범위. 그 안의 골뱅이는 표시로 바꾸지 않는다 (코드 글자는 그대로 보여야 한다) */
function codeSpans(line: string) {
  if (!line.includes("`")) return [];
  return [...line.matchAll(CODE_SPAN_RE)].map((m) => [m.index, m.index + m[0].length] as const);
}

/**
 * 화자 표시로 읽히는 `@이름@`만 렌더러용 경계 글자로 바꾼다 (뒤 공백은 그대로 둔다: 지문·대사 나누기가 이전과 같게).
 * rename: 별명으로 쓴 이름을 공식 이름으로 바꾼다. 명단을 받지 않는 화면(비회원 체험)에 보낼 때 쓴다.
 */
export function encodeSpeakerMarks(text: string, roster?: SpeakerRoster | null, rename = (name: string) => name) {
  if (!text.includes("@")) return text;
  const known = rosterKeys(roster);
  let fenced = false;
  return text
    .split("\n")
    .map((line) => {
      const fence = FENCE_RE.test(line);
      if (fence) fenced = !fenced;
      if (fenced || fence) return line;
      const spans = codeSpans(line);
      const marks = marksIn(line, known).filter((m) => !spans.some(([a, b]) => m.index >= a && m.index < b));
      if (!marks.length) return line;
      let out = "";
      let last = 0;
      for (const mark of marks) {
        const close = line.indexOf("@", mark.index + 1) + 1;
        out += `${line.slice(last, mark.index)}${MARK_OPEN}${rename(mark.name)}${MARK_CLOSE}`;
        last = close;
      }
      return out + line.slice(last);
    })
    .join("\n");
}

/**
 * 글 조각을 글자와 화자 표시로 나눈다 (말풍선 렌더러가 마크다운 글 노드를 읽을 때 쓴다).
 * encodeSpeakerMarks로 고정한 표시만 읽는다. 표시 바로 뒤 같은 줄의 공백은 표시와 함께 뗀다. 표시가 없으면 [text] 그대로다.
 */
export function splitSpeakerMarks(text: string): (string | { speaker: string })[] {
  if (!text.includes(MARK_OPEN)) return [text];
  const out: (string | { speaker: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(ENCODED_MARK_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ speaker: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** 경계 글자로 고정한 표시를 원래 `@이름@`으로 되돌린다 (렌더러가 글자로 내보내야 하는 자리에서 쓴다) */
export function decodeSpeakerMarks(text: string) {
  return text.includes(MARK_OPEN) ? text.replace(/\uE000([^\uE000\uE001\n]*)\uE001/g, "@$1@") : text;
}

const PARTIAL_MARK_RE = new RegExp(`(^|[^\\p{L}\\p{N}_.])@(?:[^@\\s"“”<>*][^@\\n"“”<>*]{0,${SPEAKER_NAME_MAX - 1}})?$`, "u");

/** 스트리밍 중 본문 끝에 아직 덜 온 화자 표시(@민, @민재)가 글자로 깜빡이지 않게 뗀다 (닫힌 표시는 그대로 둔다) */
export function dropPartialSpeakerMarker(text: string) {
  return text.replace(PARTIAL_MARK_RE, "$1");
}

/**
 * 화자 표시를 `이름: ` 으로 바꾼 본문 (복사·대화 저장·기억 요약·추천 답장·장면 이미지 묘사용).
 * 말풍선 밖으로 나가는 글은 표시를 그대로 보이지 않되, 누가 한 말인지는 남긴다(요약 모델이 화자를 뒤바꾸지 않게).
 * - `*지문* @민재@ "어디 가?"` → `*지문* 민재: "어디 가?"`
 * - 표시만 있는 줄은 지우고 다음 줄(빈 줄 건너뜀) 앞에 이름을 붙인다.
 * - rename: 모델이 쓴 이름(별명일 수도 있다)을 보여 줄 이름으로 바꾼다 (공식 이름). 코드 블록 안은 그대로다.
 * - roster: 작품의 화자 명단(speakerRoster). 화면과 같은 표시만 이름으로 바꾸게 화면에 넘기는 명단과 같은 것을 넘긴다.
 */
export function speakerMarkersToNames(
  text: string,
  rename: (name: string) => string = (name) => name,
  roster?: SpeakerRoster | null,
) {
  if (!text.includes("@")) return text;
  const known = rosterKeys(roster);
  let fenced = false;
  let pending: string | undefined;
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    const marks = fenced || fence ? [] : marksIn(line, known);
    if (!marks.length) {
      if (pending !== undefined && line.trim() && !fenced && !fence) {
        const indent = line.slice(0, line.length - line.trimStart().length);
        lines.push(`${indent}${rename(pending)}: ${line.trimStart()}`);
        pending = undefined;
      } else lines.push(line);
      continue;
    }
    pending = undefined;
    let out = line.slice(0, marks[0].index);
    marks.forEach((mark, i) => {
      const chunk = line.slice(mark.end, marks[i + 1]?.index ?? line.length);
      if (chunk.trim()) out += `${rename(mark.name)}: ${chunk}`;
      else if (i === marks.length - 1) pending = mark.name;
    });
    if (out.trim()) lines.push(pending === undefined ? out : out.trimEnd());
  }
  return lines.join("\n");
}

/**
 * 대화 저장(텍스트)의 메시지 한 덩어리. 줄마다 말한 사람이 한 번만 보이게 한다.
 * - 화자 표시가 없는 글: 지금처럼 `기본 이름: 본문` 한 덩어리.
 * - 화자 표시가 있는 글: 메시지 앞에 기본 이름을 다시 붙이지 않고 조각마다 줄을 나눈다.
 *   대사 조각은 `이름: 대사`, 표시 없는 지문 조각은 이름 없이 그대로 둔다(지문은 누구의 대사도 아니다).
 *   예) `*문이 열린다.* @한별@ "어서 와!" @서준@ "또 왔네."` → `*문이 열린다.*` / `한별: "어서 와!"` / `서준: "또 왔네."`
 * rename·roster는 speakerMarkersToNames와 같다.
 */
export function speakerTranscript(
  text: string,
  fallbackName: string,
  rename: (name: string) => string = (name) => name,
  roster?: SpeakerRoster | null,
) {
  const segments = parseSpeakerMarkers(text, roster);
  if (!segments.some((s) => s.speaker !== undefined)) return `${fallbackName}: ${text}`;
  return segments.map((s) => (s.speaker !== undefined ? `${rename(s.speaker)}: ${s.text}` : s.text)).join("\n");
}

/**
 * 인물 카드가 있는 작품의 답변 글을 모델·요약에 넘길 글로: 화자 표시를 `공식 이름: ` 으로 바꾼다.
 * 카드가 없는 작품도 대화방 이름이 있으면 화자 표시를 처리한다.
 */
export function castNamedText(text: string, cast: readonly Named[] | null | undefined, mainName?: string | null, userName = "") {
  if (!cast?.length && !mainName) return text;
  return speakerMarkersToNames(text, (name) => findCastMember(cast ?? [], name)?.name ?? name.trim(), chatRoster(cast, mainName ?? "", userName));
}

export type ResolvedSpeaker = {
  /** AI가 대신 쓴 이용자 몫. 실제 이용자 메시지와 구분하며 캐릭터 얼굴을 붙이지 않는다. */
  player?: boolean;
  /** 화면에 보일 이름. 카드가 있는 인물은 별명으로 불려도 늘 공식 이름이다 */
  name: string;
  /** 인물 카드 ID (카드에 없는 조연·캐릭터 본인은 없다) */
  memberId?: string;
  /** 카드에 고른 얼굴 이미지 주소 (넘겨받은 이미지 목록에 있을 때만: 잠긴 비공개 에셋은 보이지 않는다) */
  imageUrl?: string;
  /** 그 그림의 대화방 얼굴 위치 (lib/face-frame.ts). 없으면 기본 위치 */
  imageFace?: CharacterImage["face"];
};

type SpeakerCast = readonly Pick<CastMember, "id" | "name" | "aliases" | "imageId">[];
type SpeakerImages = readonly (Pick<CharacterImage, "id" | "url" | "castId"> & Pick<Partial<CharacterImage>, "face">)[];

/**
 * 화자 이름(모델이 쓴 그대로)을 인물 카드로 찾는다. 카드에 없으면 이름만 돌려준다.
 * 얼굴은 카드에 고른 얼굴, 없으면 그 인물로 분류한 에셋이다(castFaceImage). images에 없는 에셋(잠긴 비공개 에셋)은 쓰지 않는다.
 */
export function resolveCastSpeaker(speaker: string, cast: SpeakerCast, images: SpeakerImages = []): ResolvedSpeaker {
  const member = findCastMember(cast, speaker);
  if (!member) return { name: speaker.trim() };
  const image = castFaceImage(member, images);
  return { name: member.name, memberId: member.id, ...(image ? { imageUrl: image.url, ...(image.face ? { imageFace: image.face } : {}) } : {}) };
}

/**
 * 대화 화면의 화자 찾기: 캐릭터 본인 이름이면 null(본인 말풍선: 감정 얼굴), 인물 카드면 그 인물, 명단에 없는 조연은 이름만.
 * 같은 이름을 여러 번 찾으므로 결과를 기억한다.
 */
export function speakerResolver(input: { mainName: string; cast: SpeakerCast; images: SpeakerImages; userName?: string; authored?: boolean }) {
  const main = castKey(input.mainName);
  const memo = new Map<string, ResolvedSpeaker | null>();
  return (speaker: string): ResolvedSpeaker | null => {
    const key = castKey(speaker);
    if (!memo.has(key)) {
      // 제작자가 쓴 고정 인물 이름은 독자의 계정명·페르소나가 같더라도 바뀌지 않는다.
      const namedActor = input.authored && (key === main || findCastMember(input.cast, speaker));
      const player = !namedActor && input.userName && isPlayerSpeaker(speaker, input.userName);
      // 동명이면 캐릭터 얼굴로 단정하지 않는다. 고정 표식은 페르소나 이름이 바뀐 뒤에도 읽힌다.
      if (player) memo.set(key, { player: true, name: "이용자 역" });
      else memo.set(key, !key || key === main ? null : resolveCastSpeaker(speaker, input.cast, input.images));
    }
    return memo.get(key)!;
  };
}

/** 화자 명단과 같은 정보로 AI 답변과 제작자가 쓴 첫 장면을 구분해서 읽는다. */
export function chatSpeakers(mainName: string, userName: string, cast: SpeakerCast, images: SpeakerImages) {
  const input = { mainName, userName, cast, images };
  return {
    speakers: chatRoster(cast, mainName, userName),
    resolveSpeaker: speakerResolver(input),
    resolveOpening: speakerResolver({ ...input, authored: true }),
  };
}
