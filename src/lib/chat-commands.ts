import type { CharacterChatSettings, CreatorCommand } from "@/db/schema";
import { countShortcuts, parseShortcut, SHORTCUTS, type Shortcut } from "@/lib/chat-format";
import { withJosa } from "@/lib/josa";

/*
 * 제작자 단축어 (서버·클라이언트 공용). 제작자가 작품마다 정한 /이름 단축어로, 기본 단축어(lib/chat-format.ts SHORTCUTS)와 똑같이
 * 메시지 맨 앞에 붙여 보내면 그 답변에만 제작자가 적은 지시를 특별 지시로 더한다. 한 메시지에는 기본·제작자 단축어를 통틀어 하나만 쓴다.
 *
 * - 지시는 저장된 작품 설정(characters.chat_settings.commands)에서만 찾는다. 독자가 보낸 글은 지시가 되지 않는다.
 *   채팅 테스트는 제작자의 저장 전 초안(검증한 값)에서 찾는다.
 * - 보낼 때 서버가 사용자 메시지 meta.command에 {id, name}을 남긴다. 단축어 이름을 바꿔도 id로 같은 지시를 찾고,
 *   지운 단축어는 지시 없이 명령만 빼고 칩은 이름만 보여 준다.
 * - 쓰인 적 없는 /이름은 지금처럼 평범한 글로 둔다.
 */

export type { CreatorCommand };

export const CREATOR_COMMAND_LIMITS = { count: 10, name: 12, description: 40, instruction: 500 } as const;

/** 독자 화면에 보내는 단축어 (지시문은 보내지 않는다). retired: 지금은 없지만 이 방의 지난 메시지에 쓰인 단축어 */
export type PublicCommand = { id: string; name: string; description: string; retired?: boolean };

/** 사용자 메시지에 남기는 단축어 기록 (messages.meta.command) */
export type CommandRef = { id: string; name: string };

/** 단축어 이름: 한글·영문 등 글자와 숫자만 (띄어쓰기·기호 없이) */
const NAME_RE = /^[\p{L}\p{N}]+$/u;

/** 이름 비교 키: 띄어쓰기를 빼고 대소문자를 가리지 않는다 (/시간 경과 = /시간경과, /npc생성 = /NPC생성) */
const nameKey = (name: string) => name.replace(/\s+/g, "").toLowerCase();
const BUILTIN_KEYS = new Set(SHORTCUTS.map((s) => nameKey(s.label)));

export function isBuiltinCommandName(name: string) {
  return BUILTIN_KEYS.has(nameKey(name));
}

/** 입력칸 값 정리: 앞의 /와 띄어쓰기를 뺀다 */
export function normalizeCommandName(raw: string) {
  return raw.replace(/^[/／\s]+/, "").replace(/\s+/g, "");
}

/** 이름 문제 (없으면 null). others는 이 단축어 앞에 있는 단축어 이름들 */
export function commandNameProblem(name: string, others: readonly string[] = []): string | null {
  if (!name) return "단축어 이름을 입력해 주세요";
  if (name.length > CREATOR_COMMAND_LIMITS.name) return `단축어 이름은 ${CREATOR_COMMAND_LIMITS.name}자까지 쓸 수 있어요`;
  if (!NAME_RE.test(name)) return "단축어 이름은 한글·영문·숫자만 띄어쓰기 없이 쓸 수 있어요";
  if (isBuiltinCommandName(name)) return `${withJosa(`/${name}`, "은")} 기본 단축어라 쓸 수 없어요`;
  if (others.some((o) => nameKey(o) === nameKey(name))) return `/${name} 단축어가 이미 있어요`;
  return null;
}

/**
 * 저장된 작품 설정에서 쓸 수 있는 단축어만 고른다. 이름·지시가 비었거나 규칙에 맞지 않는 항목, 겹치는 이름은 빼고
 * 글자 수와 개수를 한도로 자른다 (검증 없이 들어온 이전 값·임시 저장본도 안전하게 쓴다).
 */
export function creatorCommands(settings: Pick<CharacterChatSettings, "commands"> | null | undefined): CreatorCommand[] {
  const list = Array.isArray(settings?.commands) ? settings.commands : [];
  const out: CreatorCommand[] = [];
  for (const raw of list) {
    if (out.length >= CREATOR_COMMAND_LIMITS.count) break;
    if (!raw || typeof raw !== "object") continue;
    const { id, name, description, instruction } = raw as Partial<Record<keyof CreatorCommand, unknown>>;
    if (typeof id !== "string" || !id || typeof name !== "string" || typeof instruction !== "string") continue;
    const clean = instruction.trim().slice(0, CREATOR_COMMAND_LIMITS.instruction);
    if (!clean || commandNameProblem(name, out.map((c) => c.name))) continue;
    out.push({
      id,
      name,
      description: typeof description === "string" ? description.trim().slice(0, CREATOR_COMMAND_LIMITS.description) : "",
      instruction: clean,
    });
  }
  return out;
}

/** 독자 화면용: 지시문을 뺀 단축어 목록 */
export function publicCommands(commands: readonly CreatorCommand[]): PublicCommand[] {
  return commands.map(({ id, name, description }) => ({ id, name, description }));
}

/**
 * 대화방 화면용 목록: 지금 단축어 + 지난 메시지에 쓰였지만 이름이 바뀌었거나 지워진 단축어(retired, 칩만 보여 준다).
 * retired는 "/" 목록에 넣지 않는다.
 */
export function roomCommands(commands: readonly CreatorCommand[], refs: readonly (CommandRef | null | undefined)[]): PublicCommand[] {
  const out = publicCommands(commands);
  for (const ref of refs) {
    if (!ref?.name || out.some((c) => nameKey(c.name) === nameKey(ref.name))) continue;
    out.push({ id: ref.id, name: ref.name, description: "", retired: true });
  }
  return out;
}

/** 메시지에 쓴 단축어 (기본 또는 제작자) */
export type ParsedCommand<T extends CommandRef = CommandRef> =
  | { kind: "builtin"; shortcut: Shortcut; label: string }
  | { kind: "creator"; command: T; label: string };

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 이름이 겹치는 항목은 앞의 것만, 기본 단축어와 같은 이름은 뺀다 */
function patternsFor<T extends CommandRef>(commands: readonly T[]) {
  const seen = new Set<string>();
  return commands.flatMap((command) => {
    const key = nameKey(command.name);
    if (!command.name || seen.has(key) || BUILTIN_KEYS.has(key)) return [];
    seen.add(key);
    const name = `/${escapeRegExp(command.name)}(?=\\s|$)`;
    return [{ command, head: new RegExp(`^${name}`, "iu"), anywhere: new RegExp(`(?:^|\\s)${name}`, "iu") }];
  });
}

/**
 * 메시지 맨 앞의 단축어를 찾는다. 기본 단축어를 먼저 보고, 다음으로 이 작품 단축어를 본다.
 * 명령 뒤에는 공백이나 끝이 와야 한다(/챕터2는 /챕터의 단축어가 아니다). 단축어가 두 종류 이상 들어 있으면 multiple=true.
 */
export function parseCommand<T extends CommandRef>(
  text: string,
  commands: readonly T[] = [],
): { command: ParsedCommand<T> | null; rest: string; multiple: boolean } {
  const trimmed = text.trimStart();
  const patterns = patternsFor(commands);
  const multiple = countShortcuts(trimmed) + patterns.filter((p) => p.anywhere.test(trimmed)).length > 1;
  const builtin = parseShortcut(trimmed);
  if (builtin.shortcut) {
    return { command: { kind: "builtin", shortcut: builtin.shortcut, label: builtin.shortcut.label }, rest: builtin.rest, multiple };
  }
  for (const { command, head } of patterns) {
    const match = trimmed.match(head);
    if (match) return { command: { kind: "creator", command, label: command.name }, rest: trimmed.slice(match[0].length).trim(), multiple };
  }
  return { command: null, rest: text, multiple };
}

/** 모델·요약에 쓰는 사용자 메시지: 명령을 빼고, 단축어만 보냈으면 "(시간 경과)"·"(챕터2)"처럼 이름만 남긴다 */
export function withoutCommand(text: string, commands: readonly CommandRef[] = []) {
  const { command, rest } = parseCommand(text, commands);
  return command ? rest || `(${command.label})` : text;
}

/** 저장된 메시지를 해석할 목록: 지금 단축어 + 이 메시지에 남긴 기록(이름이 바뀌었거나 지워졌으면) */
function commandsForMessage(commands: readonly CreatorCommand[], ref?: CommandRef | null): CommandRef[] {
  if (!ref?.name || commands.some((c) => nameKey(c.name) === nameKey(ref.name))) return [...commands];
  return [...commands, { id: ref.id, name: ref.name }];
}

/** 해석한 단축어의 지시. 이름이 바뀐 단축어는 id로 지금 지시를 찾고, 지운 단축어는 지시가 없다 */
function instructionOf(parsed: ParsedCommand | null, commands: readonly CreatorCommand[]): string | undefined {
  if (!parsed) return undefined;
  if (parsed.kind === "builtin") return parsed.shortcut.instruction;
  const found = commands.find((c) => c.id === parsed.command.id) ?? commands.find((c) => nameKey(c.name) === nameKey(parsed.command.name));
  const instruction = found?.instruction.trim().slice(0, CREATOR_COMMAND_LIMITS.instruction);
  return instruction || undefined;
}

/** 대화 기록의 한 턴. command는 사용자 메시지에 남긴 단축어 기록(meta.command) */
export type CommandTurn = { role: "user" | "assistant"; content: string; command?: CommandRef | null };

/**
 * 모델에 보낼 대화에서 단축어 명령을 빼고(withoutCommand), 마지막 턴이 단축어를 쓴 사용자 메시지면 그 지시를 돌려준다.
 * commands는 저장된 작품 단축어(creatorCommands)여야 한다. 단축어를 쓰지 않은 메시지는 글자 그대로 둔다.
 */
export function resolveTurnCommands(
  turns: readonly CommandTurn[],
  commands: readonly CreatorCommand[] = [],
): { turns: { role: "user" | "assistant"; content: string }[]; instruction?: string; command?: ParsedCommand } {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  let last: ParsedCommand | null = null;
  for (const t of turns) {
    last = null;
    if (t.role !== "user") {
      out.push({ role: t.role, content: t.content });
      continue;
    }
    const { command, rest } = parseCommand(t.content, commandsForMessage(commands, t.command));
    last = command;
    out.push({ role: t.role, content: command ? rest || `(${command.label})` : t.content });
  }
  const instruction = instructionOf(last, commands);
  return instruction && last ? { turns: out, instruction, command: last } : { turns: out };
}

/** 보낼 메시지에 남길 단축어 기록 (제작자 단축어를 썼을 때만) */
export function commandRefOf(parsed: ParsedCommand | null): CommandRef | undefined {
  return parsed?.kind === "creator" ? { id: parsed.command.id, name: parsed.command.name } : undefined;
}
