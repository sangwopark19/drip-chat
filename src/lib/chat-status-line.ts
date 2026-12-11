import type { MdInline } from "@/lib/chat-markdown";

/*
 * 답변 본문 속 상태 줄 (서버·클라이언트 공용, 순수 함수)
 *
 * 제작자가 프롬프트로 답변마다 쓰게 한 짧은 상태 줄을 지문과 구분해 보여 주려고 찾는다. 화면 표시만 바꾸고 본문·차감은 그대로다.
 *
 *   📅 D-30 | 📍 첫 출근 경호 | 💛 마음 0%     →  칸 [📅 D-30] [📍 첫 출근 경호] [💛 마음 0%]
 *   💗 마음 20                                 →  칸 [💗 마음 20]
 *
 * 상태 줄로 보는 줄 (글자만 있는 줄, 지문·대사·굵게 표시가 섞인 줄은 아니다)
 * - `|`(또는 `｜`)로 나눈 칸이 둘 이상이고, 칸마다 STATUS_PART_MAX자 이하
 * - 또는 그림 문자로 시작하는 STATUS_PART_MAX자 이하 한 칸
 * 고정 상태창(<hud …/> 태그, lib/status-window.ts)과는 다르다. 그건 본문에서 빼서 마지막 답변 아래에 따로 보여 준다.
 */

/** 상태 줄 칸 하나의 최대 글자 수 (넘으면 문장으로 본다) */
export const STATUS_PART_MAX = 40;
/** 상태 줄 한 줄의 최대 글자 수 */
const STATUS_LINE_MAX = 160;
const PICTOGRAPH_START = /^\p{Extended_Pictographic}/u;
const SEPARATOR = /\s*[|｜]\s*/;

/** 글 한 줄이 상태 줄이면 칸 목록, 아니면 null */
export function statusLineParts(line: string): string[] | null {
  const text = line.trim();
  if (!text || [...text].length > STATUS_LINE_MAX) return null;
  const parts = text.split(SEPARATOR).map((p) => p.trim());
  const fits = (p: string) => p.length > 0 && [...p].length <= STATUS_PART_MAX;
  if (parts.length >= 2) return parts.every(fits) ? parts : null;
  return PICTOGRAPH_START.test(text) && fits(text) ? [text] : null;
}

export type NarrationPiece = { type: "narration"; children: MdInline[] } | { type: "status"; lines: string[][] };

/**
 * 지문 묶음(채팅 모드 답변의 대사 사이 글)을 줄 단위로 읽어, 상태 줄은 status 조각으로 떼고 나머지는 지문으로 둔다.
 * 상태 줄이 없으면 받은 그대로 지문 하나를 돌려준다 (화면이 이전과 같다).
 */
export function splitStatusLines(children: MdInline[]): NarrationPiece[] {
  const lines = splitLines(children);
  const statuses = lines.map((line) => (line.every((n) => n.type === "text") ? statusLineParts(line.map(textOf).join("")) : null));
  if (!statuses.some(Boolean)) return [{ type: "narration", children }];

  const out: NarrationPiece[] = [];
  lines.forEach((line, i) => {
    const parts = statuses[i];
    const last = out.at(-1);
    if (parts) {
      if (last?.type === "status") last.lines.push(parts);
      else out.push({ type: "status", lines: [parts] });
      return;
    }
    if (!line.some((n) => n.type !== "text" || n.text.trim())) return;
    if (last?.type === "narration") last.children.push({ type: "text", text: "\n" }, ...line);
    else out.push({ type: "narration", children: [...line] });
  });
  return out;
}

const textOf = (node: MdInline) => (node.type === "text" ? node.text : "");

/** 인라인 노드를 줄바꿈 자리에서 줄로 나눈다 (글 노드만 줄바꿈을 품는다). */
function splitLines(children: MdInline[]): MdInline[][] {
  const lines: MdInline[][] = [[]];
  for (const node of children) {
    if (node.type !== "text") {
      lines[lines.length - 1].push(node);
      continue;
    }
    node.text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ type: "text", text: part });
    });
  }
  return lines;
}
