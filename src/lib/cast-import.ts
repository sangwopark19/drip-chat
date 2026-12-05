import { castKey } from "@/lib/cast-format";
import { CAST_ALIAS_MAX, CAST_ALIASES_MAX } from "@/lib/config";

/*
 * 메인 프롬프트에 적어 둔 등장인물을 인물 카드 후보로 옮긴다 (제작 화면 '등장인물' 탭의 「프롬프트에서 가져오기」).
 * 2026-11 '등장인물 카드 추가' 도우미가 프롬프트 끝에 붙이던 블록을 글자 그대로 읽는 결정적 파서다(AI를 쓰지 않는다).
 *
 *   ### 등장인물 · 서윤
 *   - 별칭: 윤 선배
 *   - 관계와 호칭: 민재를 형이라고 부른다.
 *   - 대표 대사: 형, 이건 내가 할게.
 *   - 이 인물만 아는 사실: 다락방 열쇠를 누가 가져갔는지 안다.
 *
 * 원문은 그대로 둔다. 후보는 제작자가 고르고 고친 것만 카드가 되고, 옮긴 블록을 프롬프트에서 지우는 것은
 * 제작자가 따로 켰을 때만(removeCastBlocks, 이 파서가 찾은 범위만) 한다.
 * 블록에 적힌 내용은 하나도 버리지 않는다: 아는 항목은 제 칸으로, 모르는 줄은 인물 설정으로, 한도를 넘는 별칭은 관계와 호칭으로 옮긴다.
 */

export type CastCandidate = {
  name: string;
  aliases: string[];
  keywords: string[];
  role: string;
  profile: string;
  speech: string;
  relations: string;
};

/** 프롬프트에서 찾은 후보. range는 원문에서 이 블록이 차지하는 범위(제목 줄부터 다음 제목 앞까지) */
export type CastBlock = CastCandidate & { range: { start: number; end: number } };

/** 블록 제목: ### 등장인물 · 이름 (구분 기호는 · : - — | 를 받는다) */
const BLOCK_HEAD = /^[ \t]*#{2,4}[ \t]*등장인물[ \t]*[·:\-—|][ \t]*(.+?)[ \t]*$/;
const HEADING = /^[ \t]*#{1,6}[ \t]+\S/;
/** `- 항목: 내용` */
const FIELD = /^[ \t]*[-*•][ \t]*([^:：\n]{1,20})[:：][ \t]*(.*)$/;

const ALIAS_LABELS = new Set(["별칭", "별명", "호칭"]);
const RELATION_LABELS = new Set(["관계와 호칭", "관계", "관계 및 호칭"]);
const SPEECH_LABELS = new Set(["대표 대사", "말투", "대사"]);
const ROLE_LABELS = new Set(["역할", "한 줄 역할"]);

const splitList = (value: string) =>
  value
    .split(/[,，、/]/)
    .map((v) => v.trim())
    .filter(Boolean);

/** 메인 프롬프트의 `### 등장인물 · 이름` 블록을 모두 찾는다 (프롬프트에 나온 순서) */
export function parseCastBlocks(prompt: string): CastBlock[] {
  const blocks: CastBlock[] = [];
  let current: { name: string; start: number; lines: string[] } | null = null;
  let offset = 0;
  const close = (end: number) => {
    if (!current) return;
    blocks.push({ ...blockFields(current.name, current.lines), range: { start: current.start, end } });
    current = null;
  };
  for (const line of prompt.split("\n")) {
    const head = line.match(BLOCK_HEAD);
    if (head || HEADING.test(line)) close(offset);
    if (head) current = { name: head[1].trim(), start: offset, lines: [] };
    else if (current) current.lines.push(line);
    offset += line.length + 1;
  }
  close(prompt.length);
  return blocks.filter((b) => b.name);
}

/** 이미 카드가 있는 인물을 가리는 열쇠: 카드의 이름·별명 (대소문자·앞뒤 공백 무시) */
export function castCardKeys(cast: readonly { name: string; aliases?: readonly string[] }[]): Set<string> {
  const keys = new Set(cast.flatMap((m) => [m.name, ...(m.aliases ?? [])]).map(castKey));
  keys.delete("");
  return keys;
}

/** 이 후보의 이름이 이미 있는 카드의 이름·별명인가 (castCardKeys로 만든 열쇠) */
export function hasCastCard(candidate: { name: string }, keys: ReadonlySet<string>) {
  return keys.has(castKey(candidate.name));
}

/**
 * 아직 카드로 옮기지 않은 `### 등장인물 · 이름` 블록 (캐릭터 설정 탭의 안내 문구가 센다).
 * 이름이 이미 있는 카드의 이름·별명이면 옮긴 것으로 본다(가져오기 창이 「이미 카드가 있어요」로 보여 주는 것과 같다).
 */
export function pendingCastBlocks(prompt: string, cast: readonly { name: string; aliases?: readonly string[] }[]): CastBlock[] {
  const keys = castCardKeys(cast);
  return parseCastBlocks(prompt).filter((block) => !hasCastCard(block, keys));
}

function blockFields(name: string, lines: string[]): CastCandidate {
  const aliases: string[] = [];
  const extraAliases: string[] = [];
  const relations: string[] = [];
  const speech: string[] = [];
  const profile: string[] = [];
  let role = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const field = line.match(FIELD);
    const label = field?.[1].trim() ?? "";
    const value = field?.[2].trim() ?? "";
    if (field && ALIAS_LABELS.has(label)) {
      for (const alias of splitList(value)) {
        if (aliases.length < CAST_ALIASES_MAX && alias.length <= CAST_ALIAS_MAX && !aliases.includes(alias)) aliases.push(alias);
        else if (!aliases.includes(alias)) extraAliases.push(alias);
      }
    } else if (field && RELATION_LABELS.has(label)) relations.push(value);
    else if (field && SPEECH_LABELS.has(label)) speech.push(value);
    else if (field && ROLE_LABELS.has(label) && !role) role = value;
    // 모르는 항목(이 인물만 아는 사실 등)과 자유롭게 쓴 줄은 항목 이름까지 그대로 인물 설정에 둔다.
    else profile.push(field ? `${label}: ${value}` : line.replace(/^[-*•][ \t]*/, ""));
  }
  if (extraAliases.length) relations.push(`다른 호칭: ${extraAliases.join(", ")}`);
  return {
    name,
    aliases,
    keywords: [],
    role,
    profile: profile.filter(Boolean).join("\n"),
    speech: speech.filter(Boolean).join("\n"),
    relations: relations.filter(Boolean).join("\n"),
  };
}

/**
 * 카드로 옮긴 블록을 프롬프트에서 지운다. ranges는 같은 프롬프트에서 parseCastBlocks가 돌려준 범위여야 한다.
 * 블록 밖의 글은 한 글자도 바꾸지 않고, 지운 자리에 남는 빈 줄만 하나로 줄인다.
 */
export function removeCastBlocks(prompt: string, ranges: readonly { start: number; end: number }[]) {
  // 모든 범위를 원래 프롬프트 기준으로 먼저 잘라 낸다. 하나씩 지우며 빈 줄을 줄이면
  // 바로 앞 블록의 끝 빈 줄까지 깎여 그 블록의 원래 범위가 어긋난다.
  const valid = ranges
    .filter(({ start, end }) => start >= 0 && end <= prompt.length && start < end)
    .sort((a, b) => a.start - b.start);
  if (!valid.length) return prompt;
  const kept: string[] = [];
  let cursor = 0;
  for (const { start, end } of valid) {
    if (start > cursor) kept.push(prompt.slice(cursor, start));
    else if (kept.length === 0) kept.push("");
    cursor = Math.max(cursor, end);
  }
  kept.push(prompt.slice(cursor));
  // 지운 자리마다 양쪽 빈 줄만 하나로 줄인다.
  return kept.reduce((text, piece) => {
    const before = text.replace(/\n+$/, "");
    const after = piece.replace(/^\n+/, "");
    return before && after ? `${before}\n\n${after}` : before || after;
  });
}
