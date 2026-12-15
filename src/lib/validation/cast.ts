import { CAST_NAME_FORBIDDEN, castCardChars, castKey, isCastNoneWord } from "@/lib/cast-format";
import {
  CAST_ALIAS_MAX,
  CAST_ALIASES_MAX,
  CAST_CARD_MAX_CHARS,
  CAST_KEYWORD_MAX,
  CAST_KEYWORDS_MAX,
  CAST_MAX,
  CAST_ROLE_MAX,
  CHARACTER_NAME_MAX,
} from "@/lib/config";
import { withJosa } from "@/lib/josa";

/*
 * 인물 카드 입력 규칙. 제작 화면의 '등장인물' 탭(입력 중 바로 표시)과 초안 스키마(저장 검사)가 같은 함수를 쓴다.
 * 이름·별명은 대화에서 그 인물을 찾고 상태 태그 cast·화자 표시(@이름@)에 쓰이므로, 작품 안에서 서로 겹치면 안 된다.
 */

export type CastDraftMember = {
  id: string;
  name: string;
  aliases: string[];
  keywords: string[];
  role: string;
  profile: string;
  speech: string;
  relations: string;
  imageId?: string;
  pinned?: boolean;
  hideOnProfile?: boolean;
};

/** 문제가 난 입력칸. 긴 설정 세 칸(인물 설정·말투·관계와 호칭)의 합계 한도는 profile로 알린다 */
export type CastProblemField = "name" | "aliases" | "keywords" | "role" | "profile";
export type CastProblem = { index: number; field: CastProblemField; message: string };

const FORBIDDEN_NOTE = "큰따옴표·쉼표·세미콜론(;)·@·*·<·>와 줄바꿈은 쓸 수 없어요";
const NONE_WORD_NOTE = "장면에 아무도 없다는 뜻으로 읽는 말이라";
const blank = (value: string | undefined) => !value?.trim();

/**
 * 손댄 곳이 하나도 없는 카드 (저장할 때 버린다).
 * 글을 쓴 칸뿐 아니라 얼굴 이미지를 골랐거나 '항상 불러오기'를 켠 카드도 빈 카드가 아니다: 이름이 없으면 버리지 않고 이름을 요구한다.
 * imageIds(작품에 있는 에셋 ID)를 넘기면 지워진 에셋을 가리키는 얼굴 이미지는 고르지 않은 것으로 본다.
 */
export function isEmptyCastMember(m: CastDraftMember, imageIds?: ReadonlySet<string>) {
  const hasImage = Boolean(m.imageId) && (!imageIds || imageIds.has(m.imageId as string));
  return (
    blank(m.name) &&
    blank(m.role) &&
    blank(m.profile) &&
    blank(m.speech) &&
    blank(m.relations) &&
    !m.aliases.some((a) => a.trim()) &&
    !m.keywords.some((k) => k.trim()) &&
    !hasImage &&
    !m.pinned &&
    !m.hideOnProfile
  );
}

/**
 * 인물 카드의 입력 문제 (빈 카드는 건너뛴다). mainName은 캐릭터 이름: 캐릭터 본인은 카드로 만들지 않으므로 같은 이름·별명을 막는다.
 * 이름이 겹치면 뒤에 있는 카드에 알린다. imageIds는 isEmptyCastMember와 같다.
 */
export function castProblems(cast: readonly CastDraftMember[], mainName = "", imageIds?: ReadonlySet<string>): CastProblem[] {
  const problems: CastProblem[] = [];
  const main = castKey(mainName);
  /** 이미 쓴 이름·별명 → 그 인물의 이름 */
  const taken = new Map<string, string>();
  cast.forEach((m, index) => {
    if (isEmptyCastMember(m, imageIds)) return;
    const add = (field: CastProblemField, message: string) => problems.push({ index, field, message });
    const name = m.name.trim();
    const key = castKey(name);
    if (!name) add("name", "인물 이름을 입력해 주세요.");
    else if (name.length > CHARACTER_NAME_MAX) add("name", `인물 이름은 ${CHARACTER_NAME_MAX}자를 초과할 수 없습니다.`);
    else if (CAST_NAME_FORBIDDEN.test(name)) add("name", `인물 이름에 ${FORBIDDEN_NOTE}.`);
    else if (isCastNoneWord(name)) add("name", `'${name}'은(는) ${NONE_WORD_NOTE} 인물 이름으로 쓸 수 없어요.`);
    else if (key === main) add("name", "캐릭터 이름과 같은 이름은 쓸 수 없어요. 캐릭터 본인은 인물 카드로 만들지 않아요.");
    else if (taken.has(key)) add("name", `'${name}'은(는) 다른 인물의 이름·별명과 겹쳐요. 인물마다 다른 이름을 써 주세요.`);

    const aliases = m.aliases.map((a) => a.trim()).filter(Boolean);
    const own = new Set([key]);
    if (aliases.length > CAST_ALIASES_MAX) add("aliases", `별명은 최대 ${CAST_ALIASES_MAX}개까지 추가할 수 있어요.`);
    for (const alias of aliases) {
      const aliasKey = castKey(alias);
      if (alias.length > CAST_ALIAS_MAX) add("aliases", `별명은 ${CAST_ALIAS_MAX}자를 초과할 수 없습니다.`);
      else if (CAST_NAME_FORBIDDEN.test(alias)) add("aliases", `별명에 ${FORBIDDEN_NOTE}.`);
      else if (isCastNoneWord(alias)) add("aliases", `'${alias}'은(는) ${NONE_WORD_NOTE} 별명으로 쓸 수 없어요.`);
      else if (aliasKey === main) add("aliases", `별명 '${alias}'이(가) 캐릭터 이름과 겹쳐요.`);
      else if (own.has(aliasKey)) add("aliases", `별명 '${alias}'이(가) 이 인물의 이름·다른 별명과 같아요.`);
      else if (taken.has(aliasKey)) add("aliases", `별명 '${alias}'이(가) '${taken.get(aliasKey)}'의 이름·별명과 겹쳐요.`);
      own.add(aliasKey);
    }

    const keywords = m.keywords.map((k) => k.trim()).filter(Boolean);
    if (keywords.length > CAST_KEYWORDS_MAX) add("keywords", `키워드는 최대 ${CAST_KEYWORDS_MAX}개까지 추가할 수 있어요.`);
    if (keywords.some((k) => k.length > CAST_KEYWORD_MAX)) add("keywords", `키워드는 ${CAST_KEYWORD_MAX}자를 초과할 수 없습니다.`);

    if (m.role.trim().length > CAST_ROLE_MAX) add("role", `한 줄 역할은 ${CAST_ROLE_MAX}자를 초과할 수 없습니다.`);

    const chars = castCardChars(m);
    if (chars > CAST_CARD_MAX_CHARS) {
      add(
        "profile",
        `인물 설정·말투·관계와 호칭은 합쳐서 ${CAST_CARD_MAX_CHARS.toLocaleString("ko-KR")}자까지 쓸 수 있어요. (지금 ${chars.toLocaleString("ko-KR")}자)`,
      );
    }

    for (const k of own) if (k && !taken.has(k)) taken.set(k, name);
  });
  if (cast.filter((m) => !isEmptyCastMember(m, imageIds)).length > CAST_MAX) {
    problems.push({ index: CAST_MAX, field: "name", message: `등장인물은 최대 ${CAST_MAX}명까지 만들 수 있어요.` });
  }
  return problems;
}

/** 안내만 하는 메모 (저장을 막지 않는다) */
export type CastNote = { index: number; field: "name" | "aliases"; message: string };

const ONE_HANGUL = /^[가-힣]$/;

/**
 * 이름·별명이 다른 인물(또는 캐릭터 본인)의 이름·별명 안에 들어 있을 때의 안내 (예: '윤'과 '윤서'). 저장은 막지 않는다.
 * 대화에서 인물을 찾을 때는 긴 이름부터 찾고 찾은 자리는 가리며(lib/ai/cast.ts findCastMentions), 한 글자 한글 이름은
 * 뒤가 비었거나 조사·호칭이 붙을 때만 찾는다. 똑같은 이름은 castProblems가 막으므로 여기서는 보지 않는다.
 * 짧은 쪽 카드에 알리고, 짧은 쪽이 캐릭터 본인이면 긴 쪽 카드에 알린다. 같은 인물의 이름·별명끼리는 보지 않는다.
 */
export function castOverlapNotes(cast: readonly CastDraftMember[], mainName = "", imageIds?: ReadonlySet<string>): CastNote[] {
  type Term = { key: string; text: string; owner: number; field: "name" | "aliases"; ownerName: string };
  const terms: Term[] = [];
  const main = mainName.trim();
  if (castKey(main)) terms.push({ key: castKey(main), text: main, owner: -1, field: "name", ownerName: "캐릭터 본인" });
  cast.forEach((m, index) => {
    if (isEmptyCastMember(m, imageIds)) return;
    const name = m.name.trim();
    if (castKey(name)) terms.push({ key: castKey(name), text: name, owner: index, field: "name", ownerName: name });
    for (const alias of m.aliases) {
      const text = alias.trim();
      if (castKey(text)) terms.push({ key: castKey(text), text, owner: index, field: "aliases", ownerName: name || `인물 ${index + 1}` });
    }
  });
  const notes: CastNote[] = [];
  const seen = new Set<string>();
  for (const short of terms) {
    for (const long of terms) {
      if (short.owner === long.owner || long.key.length <= short.key.length || !long.key.includes(short.key)) continue;
      const target = short.owner >= 0 ? short : long;
      const whose = long.owner === -1 ? "캐릭터 이름" : long.field === "name" ? `${long.ownerName}의 이름` : `${long.ownerName}의 별명`;
      const one = ONE_HANGUL.test(short.key)
        ? ` 한 글자 이름 ${withJosa(`'${short.text}'`, "은")} 뒤에 조사나 호칭이 붙을 때(${withJosa(short.text, "이")}, ${short.text} 선배)만 찾아요.`
        : "";
      const message =
        `${short.owner === -1 ? "캐릭터 이름 " : ""}${withJosa(`'${short.text}'`, "가")} ${whose} '${long.text}' 안에 들어 있어요. ` +
        `대화에서는 더 긴 이름 ${withJosa(`'${long.text}'`, "를")} 먼저 찾고, 그 자리의 ${withJosa(`'${short.text}'`, "은")} 따로 세지 않아요.${one}`;
      const id = `${target.owner}|${target.field}|${message}`;
      if (seen.has(id)) continue;
      seen.add(id);
      notes.push({ index: target.owner, field: target.field, message });
    }
  }
  return notes;
}
