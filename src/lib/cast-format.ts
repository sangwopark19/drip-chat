import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { castFaceImage } from "@/lib/cast-assets";

/*
 * 인물 카드가 답변 글에 남기는 두 가지 표시 (서버·클라이언트 공용, 순수 함수).
 *
 *   <status date="…" location="…" emotion="…" cast="민재,서윤"/>     ← 지금 장면에 있는 인물 (다음 턴에 그 카드를 이어서 불러온다)
 *   @민재@ "어디 가?" *가방을 든다.*                                  ← 대사 앞 화자 표시
 *
 * 화자 표시를 @이름@ 으로 정한 까닭:
 * - `이름: "대사"`는 지문·상태창의 `시간: …`·`장소: …`와 구분되지 않아 이름 목록 없이는 읽을 수 없다(카드에 없는 조연이 빠진다).
 * - `[이름]`은 제작자들이 상태창·선택지에 쓰는 대괄호, 마크다운 링크와 겹친다.
 * - @이름@ 은 본문에 거의 나오지 않는 글자 한 쌍이라 이름 목록 없이도 읽히고(조연 포함), 줄 앞이든 지문 뒤든 같은 규칙으로 읽으며,
 *   대사마다 붙여도 두세 토큰이다. 제니트 다인캐 작품이 쓰는 표기와 같아 옮겨 오는 제작자가 프롬프트를 고치지 않아도 된다.
 * 표시가 없는 글은 화자 없는 조각으로 돌려주므로, 표시를 쓰지 않는 작품·소설 모드는 지금처럼 보인다.
 */

type Named = Pick<CastMember, "name" | "aliases">;

/** 이름·별명에 쓸 수 없는 글자: 상태 태그 속성(")·cast 구분자(,)·화자 표시(@)·태그(<>)·줄바꿈을 깨뜨린다 */
export const CAST_NAME_FORBIDDEN = /["@,，、<>\n\r\t]/;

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
const SPEAKER_RE = new RegExp(`@([^@\\s"“”<>*][^@\\n"“”<>*]{0,${SPEAKER_NAME_MAX - 1}})@[ \\t]*`, "g");
/** 표시 바로 앞이 글자·숫자면 화자 표시가 아니다 (메일 주소 a@b.com 등) */
const WORD_CHAR = /[\p{L}\p{N}_.]/u;
const FENCE_RE = /^\s*(```|~~~)/;

type Mark = { index: number; end: number; name: string };

function marksIn(line: string): Mark[] {
  if (!line.includes("@")) return [];
  const marks: Mark[] = [];
  for (const m of line.matchAll(SPEAKER_RE)) {
    const index = m.index ?? 0;
    if (index > 0 && WORD_CHAR.test(line[index - 1])) continue;
    const name = m[1].trim();
    if (name) marks.push({ index, end: index + m[0].length, name });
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
 */
export function parseSpeakerMarkers(text: string): SpeakerSegment[] {
  if (!text) return [];
  if (!text.includes("@")) return [{ text }];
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
    const marks = fenced || fence ? [] : marksIn(line);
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

/** 화자 표시를 뺀 본문 (글자 수 계산·미리보기·소설 모드용). 표시만 있던 줄은 줄째 뺀다 */
export function stripSpeakerMarkers(text: string) {
  if (!text.includes("@")) return text;
  let fenced = false;
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    const marks = fenced || fence ? [] : marksIn(line);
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
 * 제작자가 이미 표시를 적은 줄은 그대로 둔다.
 */
export function withSpeaker(text: string, name: string) {
  const marker = speakerMarker(name);
  if (!text.trim() || marker === "@@") return text;
  const lines = text.split("\n");
  if (!lines.some((line) => QUOTE_RE.test(line))) {
    const first = lines.findIndex((line) => line.trim());
    if (first < 0 || marksIn(lines[first]).length) return text;
    return lines.map((line, i) => (i === first ? `${marker} ${line.trimStart()}` : line)).join("\n");
  }
  return lines
    .map((line) => {
      const at = line.search(QUOTE_RE);
      if (at < 0 || marksIn(line).length) return line;
      return `${line.slice(0, at)}${marker} ${line.slice(at)}`;
    })
    .join("\n");
}

/** 글 안에 화자 표시가 하나라도 있는지 (코드 블록 안은 보지 않는다) */
export function hasSpeakerMarker(text: string) {
  if (!text.includes("@")) return false;
  let fenced = false;
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    if (!fenced && !fence && marksIn(line).length) return true;
  }
  return false;
}

/**
 * 글 조각을 글자와 화자 표시로 나눈다 (말풍선 렌더러가 마크다운 글 노드를 읽을 때 쓴다).
 * 표시 바로 뒤 같은 줄의 공백은 표시와 함께 뗀다. 표시가 없으면 [text] 그대로다.
 */
export function splitSpeakerMarks(text: string): (string | { speaker: string })[] {
  const marks = marksIn(text);
  if (!marks.length) return [text];
  const out: (string | { speaker: string })[] = [];
  let last = 0;
  for (const mark of marks) {
    if (mark.index > last) out.push(text.slice(last, mark.index));
    out.push({ speaker: mark.name });
    last = mark.end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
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
 */
export function speakerMarkersToNames(text: string, rename: (name: string) => string = (name) => name) {
  if (!text.includes("@")) return text;
  let fenced = false;
  let pending: string | undefined;
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    const fence = FENCE_RE.test(line);
    if (fence) fenced = !fenced;
    const marks = fenced || fence ? [] : marksIn(line);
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
 * 인물 카드가 있는 작품의 답변 글을 모델·요약에 넘길 글로: 화자 표시를 `공식 이름: ` 으로 바꾼다.
 * 인물 카드가 없는 작품(빈 명단)은 글을 그대로 돌려준다.
 */
export function castNamedText(text: string, cast: readonly Named[] | null | undefined) {
  if (!cast?.length) return text;
  return speakerMarkersToNames(text, (name) => findCastMember(cast, name)?.name ?? name.trim());
}

export type ResolvedSpeaker = {
  /** 화면에 보일 이름. 카드가 있는 인물은 별명으로 불려도 늘 공식 이름이다 */
  name: string;
  /** 인물 카드 ID (카드에 없는 조연·캐릭터 본인은 없다) */
  memberId?: string;
  /** 카드에 고른 얼굴 이미지 주소 (넘겨받은 이미지 목록에 있을 때만: 잠긴 비공개 에셋은 보이지 않는다) */
  imageUrl?: string;
};

type SpeakerCast = readonly Pick<CastMember, "id" | "name" | "aliases" | "imageId">[];
type SpeakerImages = readonly Pick<CharacterImage, "id" | "url" | "castId">[];

/**
 * 화자 이름(모델이 쓴 그대로)을 인물 카드로 찾는다. 카드에 없으면 이름만 돌려준다.
 * 얼굴은 카드에 고른 얼굴, 없으면 그 인물로 분류한 에셋이다(castFaceImage). images에 없는 에셋(잠긴 비공개 에셋)은 쓰지 않는다.
 */
export function resolveCastSpeaker(speaker: string, cast: SpeakerCast, images: SpeakerImages = []): ResolvedSpeaker {
  const member = findCastMember(cast, speaker);
  if (!member) return { name: speaker.trim() };
  const imageUrl = castFaceImage(member, images)?.url;
  return { name: member.name, memberId: member.id, ...(imageUrl ? { imageUrl } : {}) };
}

/**
 * 대화 화면의 화자 찾기: 캐릭터 본인 이름이면 null(본인 말풍선: 감정 얼굴), 인물 카드면 그 인물, 명단에 없는 조연은 이름만.
 * 같은 이름을 여러 번 찾으므로 결과를 기억한다.
 */
export function speakerResolver(input: { mainName: string; cast: SpeakerCast; images: SpeakerImages }) {
  const main = castKey(input.mainName);
  const memo = new Map<string, ResolvedSpeaker | null>();
  return (speaker: string): ResolvedSpeaker | null => {
    const key = castKey(speaker);
    if (!memo.has(key)) memo.set(key, !key || key === main ? null : resolveCastSpeaker(speaker, input.cast, input.images));
    return memo.get(key)!;
  };
}
