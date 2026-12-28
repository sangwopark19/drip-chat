import type { CharacterDraft, EditorTab } from "@/lib/validation/character";

/*
 * 이름 자리 표기 점검 (캐릭터 편집기, 2026-12-11).
 * 아른은 {{user}}·{{char}}(중괄호 두 겹, 대소문자·띄어쓰기 무관)만 독자·캐릭터 이름으로 바꾼다(lib/chat-format.ts fillPlaceholders).
 * 다른 플랫폼에서 쓰던 표기([user]·{user}·<user>·{{유저}})나 괄호 짝이 틀린 표기는 대화와 캐릭터 페이지에 글자 그대로 보이므로,
 * 편집기가 찾아 알려 주고 제작자가 누를 때만 표준 표기로 고친다. 저장된 글을 몰래 바꾸거나 별칭으로 받아 주지 않는다.
 *
 * 오탐을 줄이려고 건너뛰는 것:
 * - 한 줄을 통째로 차지한 [user]·[유저] (프롬프트의 소제목으로 쓰는 경우) · 바로 뒤에 (가 오는 [user](…) (마크다운 링크)
 * - 같은 글에 </user>가 있는 <user> (XML처럼 감싸는 태그로 쓰는 경우)
 * - 상태창 디자인(HTML)의 {{유저}} 같은 이름: 그곳의 {{이름}}은 상태창 항목 값 자리라 바른 표기다.
 */

export type PlaceholderKind = "user" | "char";
/** 글 속 잘못 쓴 표기 하나: 쓴 글자와 바꿀 표준 표기 */
export type PlaceholderSlip = { index: number; written: string; fixed: string };

type ScanOptions = {
  /** 상태창 디자인(HTML 템플릿)처럼 {{이름}}이 다른 뜻인 글 */
  template?: boolean;
};

const STANDARD: Record<PlaceholderKind, string> = { user: "{{user}}", char: "{{char}}" };

/** {{…}} 안에 쓰면 표준 표기로 바꿀 다른 이름 */
const USER_WORDS = ["유저", "사용자", "이용자", "플레이어", "username", "user_name", "user name"];
const CHAR_WORDS = ["캐릭터", "캐릭", "봇", "bot", "charname", "char_name", "character"];

const kindOf = (word: string): PlaceholderKind => (/^user$/i.test(word) || USER_WORDS.includes(word.toLowerCase()) ? "user" : "char");

/** 괄호 짝이 틀린 user·char ({user}, {{user}, {user}}, {{{user}}} 등). 정확히 두 겹씩이면 바른 표기 */
const BRACES = /(\{+)\s*(user|char)\s*(\}+)/gi;
/** 대괄호 표기 */
const SQUARE = /\[\s*(user|char|유저|사용자|이용자)\s*\]/gi;
/** 꺾쇠 표기 (캐릭터 카드 규격의 옛 <USER>·<BOT>) */
const ANGLE = /<\s*(user|char|bot)\s*>/gi;
/** {{…}} 안의 다른 이름 */
const OTHER_WORDS = new RegExp(`\\{\\{\\s*(${[...USER_WORDS, ...CHAR_WORDS].map((w) => w.replace(/ /g, "\\s")).join("|")})\\s*\\}\\}`, "gi");

/** 한 줄을 통째로 차지한 표기 (소제목) */
function wholeLine(text: string, index: number, length: number) {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index + length);
  return text.slice(start, end === -1 ? undefined : end).trim().length === text.slice(index, index + length).trim().length;
}

/** 글 속 잘못 쓴 이름 자리 표기 (앞에서부터, 겹치지 않게) */
export function findPlaceholderSlips(text: string, options: ScanOptions = {}): PlaceholderSlip[] {
  if (!text) return [];
  const found: PlaceholderSlip[] = [];
  const add = (index: number, written: string, kind: PlaceholderKind) => found.push({ index, written, fixed: STANDARD[kind] });

  for (const m of text.matchAll(BRACES)) {
    if (m[1].length === 2 && m[3].length === 2) continue;
    add(m.index, m[0], kindOf(m[2]));
  }
  for (const m of text.matchAll(SQUARE)) {
    if (text[m.index + m[0].length] === "(" || wholeLine(text, m.index, m[0].length)) continue;
    add(m.index, m[0], kindOf(m[1]));
  }
  for (const m of text.matchAll(ANGLE)) {
    if (new RegExp(`<\\s*/\\s*${m[1]}\\s*>`, "i").test(text)) continue;
    add(m.index, m[0], kindOf(m[1]));
  }
  if (!options.template) {
    for (const m of text.matchAll(OTHER_WORDS)) add(m.index, m[0], kindOf(m[1].replace(/\s+/g, " ")));
  }

  found.sort((a, b) => a.index - b.index);
  const out: PlaceholderSlip[] = [];
  for (const slip of found) {
    const last = out.at(-1);
    if (last && slip.index < last.index + last.written.length) continue;
    out.push(slip);
  }
  return out;
}

/** 잘못 쓴 표기를 모두 표준 표기로 바꾼 글 */
export function fixPlaceholderSlips(text: string, options: ScanOptions = {}): string {
  const slips = findPlaceholderSlips(text, options);
  if (!slips.length) return text;
  let out = "";
  let at = 0;
  for (const slip of slips) {
    out += text.slice(at, slip.index) + slip.fixed;
    at = slip.index + slip.written.length;
  }
  return out + text.slice(at);
}

/* ───────── 초안 전체 ───────── */

type Path = (string | number)[];
type DraftText = { tab: EditorTab; where: string; path: Path; text: string; template?: boolean };

const str = (value: unknown) => (typeof value === "string" ? value : "");
const nth = (title: unknown, index: number) => str(title).trim() || `${index + 1}번째`;

/** 이름 자리를 쓸 수 있는 초안의 글 칸 (이름·키워드·별명·태그처럼 이름 자리를 쓰지 않는 칸은 뺀다) */
function draftTexts(draft: CharacterDraft): DraftText[] {
  const out: DraftText[] = [];
  const push = (tab: EditorTab, where: string, path: Path, text: unknown, template?: boolean) => {
    if (typeof text === "string" && text) out.push({ tab, where, path, text, ...(template ? { template } : {}) });
  };

  push("profile", "한 줄 소개", ["tagline"], draft.tagline);
  push("profile", "작품 소개", ["description"], draft.description);
  push("details", "상세 설정", ["systemPrompt"], draft.systemPrompt);
  push("details", "AI용 인물 요약", ["aiSummary"], draft.aiSummary);

  const game = draft.chatSettings.game;
  if (game) {
    push("details", "게임 목표", ["chatSettings", "game", "goal"], game.goal);
    push("details", "게임 진행 규칙", ["chatSettings", "game", "rules"], game.rules);
    for (const key of ["stats", "items"] as const) {
      game[key].forEach((entry, i) => push("details", `게임 · ${nth(entry.name, i)} 규칙`, ["chatSettings", "game", key, i, "hint"], entry.hint));
    }
    for (const [key, label] of [["enemy", "적"], ["quest", "퀘스트"], ["shop", "상점"]] as const) {
      for (const [field, value] of Object.entries(game[key] ?? {})) {
        if (field !== "currency") push("details", `게임 · ${label}`, ["chatSettings", "game", key, field], value);
      }
    }
  }

  const status = draft.chatSettings.statusWindow;
  if (status) {
    push("details", "고정 상태창 · 제목", ["chatSettings", "statusWindow", "title"], status.title);
    status.fields?.forEach((field, i) => {
      const name = `고정 상태창 · ${nth(field.label, i)}`;
      push("details", `${name} 값 규칙`, ["chatSettings", "statusWindow", "fields", i, "hint"], field.hint);
      push("details", `${name} 시작 값`, ["chatSettings", "statusWindow", "fields", i, "initial"], field.initial);
    });
    status.buttons?.forEach((group, i) =>
      push("details", "고정 상태창 · 버튼 묶음 이름", ["chatSettings", "statusWindow", "buttons", i, "label"], group.label),
    );
    push("details", "고정 상태창 · 디자인", ["chatSettings", "statusWindow", "template"], status.template, true);
  }

  draft.cast.forEach((member, i) => {
    const name = `등장인물 ${nth(member.name, i)}`;
    push("cast", `${name} · 한 줄 역할`, ["cast", i, "role"], member.role);
    push("cast", `${name} · 인물 설정`, ["cast", i, "profile"], member.profile);
    push("cast", `${name} · 말투·대표 대사`, ["cast", i, "speech"], member.speech);
    push("cast", `${name} · 관계와 호칭`, ["cast", i, "relations"], member.relations);
  });

  draft.scenarios.forEach((scenario, i) => {
    const name = `시작 설정 ${nth(scenario.title, i)}`;
    push("start", `${name} · 시작 날짜·시간`, ["scenarios", i, "date"], scenario.date);
    push("start", `${name} · 시작 장소`, ["scenarios", i, "location"], scenario.location);
    push("start", `${name} · 첫 상황`, ["scenarios", i, "situation"], scenario.situation);
    push("start", `${name} · 첫 대사`, ["scenarios", i, "firstMessage"], scenario.firstMessage);
    push("start", `${name} · 플레이 가이드`, ["scenarios", i, "playGuide"], scenario.playGuide);
    scenario.replySuggestions?.forEach((reply, j) => push("start", `${name} · 추천 답변`, ["scenarios", i, "replySuggestions", j], reply));
  });

  draft.keywordBooks.forEach((book, i) => push("keyword", `로어북 ${nth(book.title, i)} · 내용`, ["keywordBooks", i, "content"], book.content));

  draft.chatSettings.commands?.forEach((command, i) => {
    const name = `단축어 ${str(command.name).trim() ? `/${str(command.name).trim()}` : nth("", i)}`;
    push("other", `${name} · 설명`, ["chatSettings", "commands", i, "description"], command.description);
    push("other", `${name} · 지시`, ["chatSettings", "commands", i, "instruction"], command.instruction);
  });
  return out;
}

/** 잘못 쓴 표기가 있는 칸 (탭 순서는 초안 칸 순서를 따른다) */
export type PlaceholderSpot = { tab: EditorTab; where: string; slips: PlaceholderSlip[] };

export function placeholderSpots(draft: CharacterDraft): PlaceholderSpot[] {
  const spots: PlaceholderSpot[] = [];
  for (const entry of draftTexts(draft)) {
    const slips = findPlaceholderSlips(entry.text, { template: entry.template });
    if (slips.length) spots.push({ tab: entry.tab, where: entry.where, slips });
  }
  return spots;
}

/** 초안의 잘못 쓴 표기를 모두 표준 표기로 바꾼다 (바뀐 칸이 없으면 같은 초안) */
export function fixDraftPlaceholders(draft: CharacterDraft): CharacterDraft {
  const entries = draftTexts(draft)
    .map((entry) => ({ ...entry, fixed: fixPlaceholderSlips(entry.text, { template: entry.template }) }))
    .filter((entry) => entry.fixed !== entry.text);
  if (!entries.length) return draft;
  const next = structuredClone(draft);
  for (const entry of entries) {
    let node: unknown = next;
    for (const key of entry.path.slice(0, -1)) node = (node as Record<string | number, unknown>)[key];
    (node as Record<string | number, unknown>)[entry.path.at(-1)!] = entry.fixed;
  }
  return next;
}
