import { designHtml } from "./design-html";
import type { StatusTemplateNode } from "./status-template";

export const COMMAND_TEMPLATE_MAX = 6_000;
export const COMMAND_TEMPLATES_TOTAL = 30_000;
export const SLOT = /(\{\{(?:제목|본문|이름|내용)\}\})/g;
export type CommandTemplate = {
  nodes: StatusTemplateNode[];
  title: boolean;
  body: boolean;
  repeat: boolean;
  rowSize: number;
};

/** 한 답변 후보에 저장할 정적 구조다. 원문, 제거한 속성, AI 지시는 포함하지 않는다. */
export function compileCommand(source: string): {
  template?: CommandTemplate; text: string; issues: string[]; error?: string;
} {
  const { nodes, issues, error, text } = designHtml(source.slice(0, COMMAND_TEMPLATE_MAX), true);
  const fail = (reason: string) => ({ issues, text, error: reason });
  if (source.length > COMMAND_TEMPLATE_MAX) return fail("단축어 양식은 6,000자까지 쓸 수 있어요.");
  if (error) return fail(error);
  const slots = new Set<string>();
  let groups = 0;
  let rowSize = 0;
  let size = 0;
  let problem = "";
  function walk(list: StatusTemplateNode[], inRow: boolean) {
    for (const node of list) {
      size++;
      if (inRow) rowSize++;
      if (typeof node !== "string") {
        if (node.a?.repeat) groups++;
        walk(node.c ?? [], !!node.a?.repeat || inRow);
        continue;
      }
      for (const [part] of node.matchAll(/\{\{[^{}]*\}\}/g)) {
        if (!["{{제목}}", "{{본문}}", "{{이름}}", "{{내용}}"].includes(part)) {
          problem = "사용할 수 있는 자리는 {{제목}}, {{본문}}, {{이름}}, {{내용}}이에요.";
        } else if (slots.has(part)) problem = part + " 자리는 한 번만 넣어 주세요.";
        else if (inRow !== (part === "{{이름}}" || part === "{{내용}}")) {
          problem = "반복 영역 안에는 {{이름}}과 {{내용}}을, 밖에는 {{제목}}과 {{본문}}을 넣어 주세요.";
        }
        slots.add(part);
      }
    }
  }
  walk(nodes, false);
  if (size > 400) return fail("양식의 요소와 글 조각은 400개까지 넣을 수 있어요.");
  if (groups > 1) return fail("반복 영역은 하나만 넣어 주세요.");
  if (problem) return fail(problem);
  const title = slots.has("{{제목}}");
  const body = slots.has("{{본문}}");
  if (groups && (!slots.has("{{이름}}") || !slots.has("{{내용}}"))) return fail("반복 영역에 {{이름}}과 {{내용}}을 하나씩 넣어 주세요.");
  if (!body && (!groups || title)) return fail("{{본문}} 또는 이름과 내용을 담은 반복 영역을 넣어 주세요.");
  return { template: { nodes, title, body, repeat: !!groups, rowSize }, text, issues };
}

export function templateInstruction(plan: CommandTemplate) {
  const rows = "한 줄에 하나씩 '이름: 내용'으로 쓴다. 한 항목 안에서는 줄을 바꾸지 않는다.";
  return [
    "HTML과 자리 이름은 쓰지 않는다.",
    plan.title && "첫 줄은 '# 제목'으로 쓴다.",
    plan.body && "본문은 마크다운으로 쓴다.",
    plan.body && plan.repeat && "본문 다음에 '## 댓글'만 한 줄로 쓰고, 그 아래에 댓글을 쓴다.",
    plan.repeat && rows,
  ].filter(Boolean).join(" ");
}

/** 이미지 코드 한 줄은 발신자가 아니다. 행으로 읽을 수 없으면 문서 파서가 원문을 처리한다. */
export function messageRow(line: string) {
  if (/^\s*img:/i.test(line)) return;
  const match = /^([^:：|\x60>]{1,40})[:：]\s*(\S.*)$/.exec(line);
  if (match?.[1].trim()) return { name: match[1].trim(), content: match[2] };
}

/** 제목·본문·반복 영역을 전부 읽을 수 없으면 호출자가 원문 전체를 문서로 보여 준다. */
export function templateValues(plan: CommandTemplate, source: string) {
  const lines = source.trim().split(/\r?\n/);
  const title = plan.title ? /^#\s+(\S.*)$/.exec(lines.shift() ?? "")?.[1] : undefined;
  if (plan.title && !title) return;
  const split = plan.body && plan.repeat ? lines.findIndex(line => /^##\s+댓글\s*$/.test(line)) : lines.length;
  if (split < 0) return;
  const post = plan.body ? lines.slice(0, split).join("\n").trim() : "";
  if (plan.body && !post) return;
  const rows: { name: string; content: string }[] = [];
  if (plan.repeat) {
    for (const line of lines.slice(plan.body ? split + 1 : 0)) {
      if (!line.trim()) continue;
      const row = messageRow(line);
      if (!row) return;
      rows.push(row);
    }
    if (!rows.length || rows.length > 50 || rows.length * plan.rowSize > 2000) return;
  }
  return { title, post, rows };
}
