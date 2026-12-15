import { parseStatusTemplate, templateIssueText, templateText, type StatusTemplateNode } from "@/lib/status-template";

const COLORS = /^(?:#[a-f\d]{3}|#[a-f\d]{6}|[a-z]{3,20}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
const SPACING = /^(?:0|(?:[1-9]|[1-3]\d|4[0-8])px)$/;
const BORDER = /^(?:[1-6]px (?:solid|dashed|dotted) (?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,20}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))|none)$/i;
const STYLES = new Map([
  ["border", BORDER], ["border-left", BORDER], ["border-bottom", BORDER], ["border-top", BORDER],
  ["background", COLORS], ["font-size", /^(?:1[0-9]|2[0-9]|3[0-2])px$/],
  ["font-weight", /^(?:normal|bold|[1-9]00)$/], ["font-style", /^(?:normal|italic)$/],
  ["text-decoration", /^(?:underline|line-through|none)$/], ["line-height", /^(?:1(?:\.[0-9])?|2)$/],
  ["color", COLORS], ["background-color", COLORS], ["text-align", /^(left|center|right|start|end)$/],
  ["display", /^(block|inline|inline-block|flex)$/], ["flex-direction", /^(row|column)$/],
  ["flex-wrap", /^wrap$/], ["justify-content", /^(center|space-between|space-around|flex-start|flex-end)$/],
  ["align-items", /^(center|stretch|flex-start|flex-end)$/], ["padding", SPACING], ["gap", SPACING],
  ["border-radius", SPACING], ["margin-top", SPACING], ["margin-bottom", SPACING],
]);

/** 상태창 파서의 정리된 트리를 더 좁힌다. 속성은 명시적으로 다시 만들고 표·버튼 등은 글만 남긴다. */
export function designHtml(source: string, allowRepeat = false) {
  const parsed = parseStatusTemplate(source, allowRepeat);
  const issues = new Set(parsed.issues.map(i => i.kind === "motion" ? "움직임과 style 태그는 제외해요" : templateIssueText(i)));
  if (/<style\b/i.test(source)) issues.add("움직임과 style 태그는 제외해요");
  const clean = (nodes: StatusTemplateNode[]): StatusTemplateNode[] => nodes.flatMap((node): StatusTemplateNode[] => {
    if (typeof node === "string") return [node];
    const children = clean(node.c ?? []);
    if (!["div", "span", "br", "hr", "b", "strong", "i", "em", "u", "s", "mark", "small", "details", "summary", "ul", "ol", "li"].includes(node.t)) {
      issues.add("<" + node.t + "> 태그는 글만 남겨요");
      return children;
    }
    for (const attr of Object.keys(node.a ?? {})) {
      if (attr !== "style" && attr !== "open" && attr !== "repeat") issues.add(attr + " 속성은 제외해요");
    }
    const style = node.a?.style?.filter(([key, value]) => {
      if (STYLES.get(key)?.test(value)) return true;
      issues.add(key + " 스타일은 제외해요");
      return false;
    });
    const open = node.t === "details" && node.a?.open;
    return [{ t: node.t, a: { ...(style?.length ? { style } : {}), ...(open ? { open: true } : {}), ...(node.a?.repeat ? { repeat: true } : {}) }, c: children }];
  });
  const nodes = clean(parsed.nodes);
  const limit = parsed.issues.find(i => i.kind === "limit");
  return { nodes, issues: [...issues], text: templateText(nodes), error: limit && templateIssueText(limit) };
}
