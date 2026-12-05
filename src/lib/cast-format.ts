import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";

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
 * 표시가 없는 글은 화자 없는 조각으로 돌려주므로, 표시를 쓰지 않는 작품·소설 모드는 지금처럼 보인다.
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

/** 캐릭터 소개 화면에 보여 주는 항목: 이름·한 줄 역할·얼굴 이미지 ID뿐이다 (카드 본문·별명·키워드는 제작자 프롬프트라 내보내지 않는다) */
export type PublicCastMember = Pick<CastMember, "id" | "name" | "role" | "imageId">;

export function publicCast(cast: readonly CastMember[] | null | undefined): PublicCastMember[] {
  return (cast ?? [])
    .filter((m) => m.name.trim())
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
  /** 이 조각을 말한 인물 이름(모델이 쓴 그대로). 표시가 없는 글이면 없다 → 화면은 지금처럼 캐릭터 본인의 말풍선으로 그린다 */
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

/** 화자 표시를 뺀 본문 (글자 수 계산·미리보기·복사용). 표시만 있던 줄은 줄째 뺀다. roster는 parseSpeakerMarkers와 같다 */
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

const QUOTE_RE = /["“]/;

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
  return lines
    .map((line) => {
      const at = line.search(QUOTE_RE);
      if (at < 0 || marksIn(line, known).length) return line;
      return `${line.slice(0, at)}${marker} ${line.slice(at)}`;
    })
    .join("\n");
}

export type ResolvedSpeaker = {
  /** 화면에 보일 이름. 카드가 있는 인물은 별명으로 불려도 늘 공식 이름이다 */
  name: string;
  /** 인물 카드 ID (카드에 없는 조연·캐릭터 본인은 없다) */
  memberId?: string;
  /** 카드에 고른 얼굴 이미지 주소 (넘겨받은 이미지 목록에 있을 때만: 잠긴 비공개 에셋은 보이지 않는다) */
  imageUrl?: string;
};

/** 화자 이름(모델이 쓴 그대로)을 인물 카드로 찾는다. 카드에 없으면 이름만 돌려준다 */
export function resolveCastSpeaker(
  speaker: string,
  cast: readonly Pick<CastMember, "id" | "name" | "aliases" | "imageId">[],
  images: readonly Pick<CharacterImage, "id" | "url">[] = [],
): ResolvedSpeaker {
  const member = findCastMember(cast, speaker);
  if (!member) return { name: speaker.trim() };
  const imageUrl = member.imageId ? images.find((i) => i.id === member.imageId)?.url : undefined;
  return { name: member.name, memberId: member.id, ...(imageUrl ? { imageUrl } : {}) };
}
