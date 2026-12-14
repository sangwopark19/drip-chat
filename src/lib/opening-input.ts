import { DRAFT_LIMITS } from "@/lib/validation/character";

/** 마지막 줄의 독립된 대사만 제안한다. 중간 인용·표·코드와 닫히지 않은 블록은 직접 선택한다. */
export function suggestedBoundary(source: string): number | null {
  const text = source.trimEnd();
  const lines = text.split("\n");
  let fence = "";
  for (const line of lines) {
    const run = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!run) continue;
    if (!fence) fence = run[1];
    else if (run[1].startsWith(fence) && !run[2].trim()) fence = "";
  }
  const last = lines.at(-1)!;
  if (fence || /^[ \t]*(?:>|\||`|~|#|[-+*] )/.test(last) || last.includes("|") || /^(?: {4}|\t)/.test(last)) return null;
  const dialogue = /(?:^|\s)(@[^@\n]{1,30}@[ \t]*)?("[^"]+"|“[^“”]+”|「[^「」]+」|『[^『』]+』)$/.exec(last);
  if (!dialogue) return null;
  const at = text.length - dialogue[2].length - (dialogue[1]?.length ?? 0);
  const prefix = last.slice(0, dialogue.index).trim();
  if (!text.slice(0, at).trim() || prefix.includes("`")) return null;
  // 서술 도중 따온 문장은 큰따옴표로 끝나도 말풍선인지 단정하지 않는다.
  if (prefix && !dialogue[1] && !/["”」』]$/.test(prefix)) return null;
  return at;
}

export function openingSplit(source: string, at: number | null) {
  const pos = at ?? source.length;
  const situation = source.slice(0, pos);
  const firstMessage = source.slice(pos);
  const broken = /[\uD800-\uDBFF]$/.test(situation) && /^[\uDC00-\uDFFF]/.test(firstMessage);
  const valid = !broken && !!situation.trim() && !!firstMessage.trim() &&
    situation.length <= DRAFT_LIMITS.situation && firstMessage.length <= DRAFT_LIMITS.firstMessage;
  return { situation, firstMessage, valid };
}
