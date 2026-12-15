/*
 * 고정 상태창 HTML 디자인 (서버·클라이언트 공용, 순수 함수)
 *
 * 제작자가 상태창 모양을 HTML로 직접 꾸민다(카미챗 'HTML 프로 모드'와 같은 방식). 값은 AI가 지금처럼 <hud …/> 태그로만 채우고,
 * 디자인은 그 값을 {{항목 이름}} 자리에 넣어 보여 줄 뿐이다. 그래서 프롬프트·차감은 디자인이 있든 없든 같다.
 *
 * 보안: 제작자 HTML은 화면에 그대로 넣지 않는다(innerHTML·dangerouslySetInnerHTML을 쓰지 않는다).
 * 이 파일이 허용한 태그·속성·스타일만 골라 트리(StatusTemplateNode)로 만들고, 화면(components/chat/status-template-view.tsx)은
 * 그 트리를 React 요소로 다시 그린다. 글자는 React가 글자로만 넣으므로 스크립트가 들어갈 자리가 없다.
 * - style 태그는 @keyframes 숫자만 따로 읽고 스타일시트 자체는 버린다(lib/status-motion.ts).
 * - 태그: 글·목록·표·접기(details)·막대(meter·progress)·단축어 버튼만. script·style·img·a·iframe·form·input·svg …는 버린다.
 *   비밀번호를 받을 입력칸·밖으로 나가는 링크·외부 이미지가 없어 가짜 로그인 창이나 정보 유출 통로가 되지 않는다.
 * - 속성: style·title·aria-label·data-tab·data-command(버튼)·open(접기)·colspan·rowspan·막대 숫자 속성만. class·id·on…은 버린다
 *   (class를 열면 사이트의 Tailwind 클래스로 화면 전체를 덮는 고정 상자를 만들 수 있다).
 * - 스타일: 허용한 속성만, url()·image()·@·\·주석 같은 외부 요청·우회 글자가 든 값은 버린다. position은 static·relative·absolute만
 *   (화면은 디자인을 contain·overflow로 가둬 상태창 칸 밖으로 그리지 못하게 한다).
 *
 * 문법
 * - {{항목 이름}}: 그 항목의 지금 값 (띄어쓰기·대소문자는 상태창 태그와 같은 규칙으로 맞춘다). {{항목|기본값}}은 값이 없을 때 기본값.
 * - style·meter/progress의 숫자 속성 안의 {{항목}}은 값의 첫 숫자만 넣는다(없으면 기본값의 숫자, 그것도 없으면 0). 예: width:{{호감도}}%
 * - {{char}}·{{user}}: 캐릭터·유저 이름 (글자로만 넣는다).
 * - <button data-command="기록확인">: 누르면 입력창에 /기록확인 단축어가 들어간다. 이 작품 단축어와 기본 단축어 이름을 쓸 수 있다.
 * - data-tab="이름": 이어 붙은 형제 요소들을 탭으로 묶는다.
 * - <details><summary>: 접고 펼치기.
 */

import { MOTION_LIMITS, readKeyframes, resolveMotion, type StatusMotion } from "./status-motion";

export const STATUS_TEMPLATE_LIMITS = {
  /** 디자인 HTML 글자 수 */
  chars: 30_000,
  /** 요소·글 조각 수 */
  nodes: 3_000,
  /** 겹친 깊이 */
  depth: 24,
  /** 탭 이름 글자 수 */
  tab: 20,
  /** 단축어 버튼 이름 글자 수 (단축어 이름 한도보다 넉넉히) */
  command: 30,
} as const;

/** 정리한 트리의 요소. t: 화면에 그릴 태그, a: 정리한 속성, c: 자식 */
export type StatusTemplateElement = {
  t: StatusTemplateTag;
  a?: StatusTemplateAttrs;
  c?: StatusTemplateNode[];
};
/** 글 조각은 문자열 그대로 둔다 ({{…}} 자리는 그릴 때 채운다) */
export type StatusTemplateNode = string | StatusTemplateElement;

export type StatusTemplateAttrs = {
  /** 정리한 스타일 선언 [속성 이름, 값] (값의 {{…}}는 그릴 때 숫자로 채운다) */
  style?: [string, string][];
  motion?: StatusMotion;
  title?: string;
  label?: string;
  tab?: string;
  command?: string;
  open?: true;
  /** 단축어 양식에서만 사용한다. */
  repeat?: true;
  colSpan?: number;
  rowSpan?: number;
  /** meter·progress 숫자 속성 (값의 {{…}}는 그릴 때 숫자로 채운다) */
  value?: string;
  min?: string;
  max?: string;
  low?: string;
  high?: string;
  optimum?: string;
};

/** 화면에 그리는 태그. 문단·제목·구획은 div로 그린다(사이트 제목 순서를 흐리지 않고, p 안 div 같은 중첩 경고를 피한다) */
export const STATUS_TEMPLATE_TAGS = [
  "div",
  "span",
  "br",
  "hr",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "small",
  "sub",
  "sup",
  "mark",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "details",
  "summary",
  "pre",
  "code",
  "button",
  "meter",
  "progress",
] as const;
export type StatusTemplateTag = (typeof STATUS_TEMPLATE_TAGS)[number];

const DRAWN = new Set<string>(STATUS_TEMPLATE_TAGS);
/** div로 바꿔 그리는 블록 태그 */
const AS_DIV = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "section", "header", "footer", "article", "aside", "main", "nav", "figure", "figcaption", "blockquote", "center", "address"]);
/** 내용째 버리는 태그 (스크립트·스타일·다른 문서·입력 장치·그림) */
const DROP_WITH_CONTENT = new Set([
  "script",
  "style",
  "template",
  "textarea",
  "title",
  "xmp",
  "noscript",
  "iframe",
  "noembed",
  "noframes",
  "svg",
  "math",
  "object",
  "embed",
  "select",
  "video",
  "audio",
  "canvas",
  "head",
  "plaintext",
  "frameset",
  "dialog",
]);
/** 내용을 글로 읽지 않는 태그 (닫는 태그까지 통째로 건너뛴다) */
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "xmp", "noscript", "iframe", "noembed", "noframes", "template", "plaintext"]);
/** 닫는 태그가 없는 태그 */
const VOID = new Set(["br", "hr", "img", "input", "link", "meta", "base", "source", "track", "wbr", "area", "col", "embed", "param", "keygen"]);
/** 새로 열면 바로 앞에 열린 같은 무리의 태그를 닫는 태그.
 * 태그 이름은 제작자가 쓴 글이라 Map으로 둔다(객체면 <constructor> 같은 이름이 Object.prototype을 집어 파서가 멈춘다). */
const IMPLIED_CLOSE = new Map<string, readonly string[]>([
  ["li", ["li"]],
  ["dt", ["dt", "dd"]],
  ["dd", ["dt", "dd"]],
  ["tr", ["tr", "td", "th"]],
  ["td", ["td", "th"]],
  ["th", ["td", "th"]],
  ["thead", ["tbody", "tfoot", "tr", "td", "th"]],
  ["tbody", ["thead", "tbody", "tfoot", "tr", "td", "th"]],
  ["tfoot", ["thead", "tbody", "tr", "td", "th"]],
  ["summary", ["summary"]],
]);
/** 표 구조 태그: 사이의 공백 글은 버린다 */
const TABLE_PARTS = new Set(["table", "thead", "tbody", "tfoot", "tr"]);

/** 허용하는 스타일 속성 */
const STYLE_PROPS = new Set([
  "color",
  "background",
  "background-color",
  "background-image",
  "background-size",
  "background-position",
  "background-repeat",
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-color",
  "border-style",
  "border-width",
  "border-radius",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-left-radius",
  "border-bottom-right-radius",
  "border-collapse",
  "border-spacing",
  "outline",
  "outline-offset",
  "box-shadow",
  "box-sizing",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "width",
  "min-width",
  "max-width",
  "height",
  "min-height",
  "max-height",
  "aspect-ratio",
  "display",
  "flex",
  "flex-direction",
  "flex-wrap",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "flex-flow",
  "order",
  "align-items",
  "align-self",
  "align-content",
  "justify-content",
  "justify-items",
  "justify-self",
  "place-items",
  "place-content",
  "gap",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-template-areas",
  "grid-column",
  "grid-row",
  "grid-area",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "inset",
  "z-index",
  "overflow",
  "overflow-x",
  "overflow-y",
  "transform",
  "transform-origin",
  "rotate",
  "scale",
  "translate",
  "opacity",
  "visibility",
  "filter",
  "mix-blend-mode",
  "font",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant",
  "font-variant-numeric",
  "letter-spacing",
  "word-spacing",
  "line-height",
  "text-align",
  "text-decoration",
  "text-decoration-line",
  "text-decoration-color",
  "text-decoration-style",
  "text-decoration-thickness",
  "text-underline-offset",
  "text-transform",
  "text-indent",
  "text-shadow",
  "text-overflow",
  "white-space",
  "word-break",
  "overflow-wrap",
  "word-wrap",
  "line-clamp",
  "-webkit-line-clamp",
  "-webkit-box-orient",
  "vertical-align",
  "list-style",
  "list-style-type",
  "list-style-position",
  "table-layout",
  "caption-side",
  "empty-cells",
  "cursor",
  "accent-color",
  "writing-mode",
  "direction",
  "hyphens",
  "tab-size",
  "object-fit",
  "isolation",
]);
/** 값에 있으면 버리는 글자: 외부 요청(url·image·src)·옛 브라우저 식(expression)·우회용 이스케이프·주석·규칙 블록 */
const UNSAFE_VALUE = /url\s*\(|image(?:-set)?\s*\(|element\s*\(|cross-fade\s*\(|src\s*\(|expression\s*\(|paint\s*\(|attr\s*\(|env\s*\(|javascript:|\\|@|<|>|\{|\}|\/\*|\*\/|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/i;
const POSITION_VALUES = new Set(["static", "relative", "absolute"]);
const DISPLAY_VALUES = new Set([
  "block",
  "inline",
  "inline-block",
  "flex",
  "inline-flex",
  "grid",
  "inline-grid",
  "none",
  "contents",
  "table",
  "table-row",
  "table-cell",
  "list-item",
  "flow-root",
  "-webkit-box",
]);
/** 사용자 정의 속성(--이름) */
const CUSTOM_PROP = /^--[A-Za-z0-9_-]{1,40}$/;
/** 숫자 자리 속성의 값: 숫자 또는 {{…}}만 */
const NUMBER_ATTR = /^\s*(?:-?\d+(?:\.\d+)?|\{\{[^{}]{1,40}\}\})\s*$/;

const NUMBER_ATTRS = ["value", "min", "max", "low", "high", "optimum"] as const;

/** {{이름}} 또는 {{이름|기본값}} */
export const PLACEHOLDER_RE = /\{\{\s*([^{}|]{1,40}?)\s*(?:\|([^{}]{0,80}))?\}\}/g;

/** 정리하면서 버린 것 (제작 화면에 알린다). 같은 종류는 한 번만 */
export type StatusTemplateIssue =
  | { kind: "tag"; name: string }
  | { kind: "attr"; name: string }
  | { kind: "style"; name: string }
  | { kind: "style-value"; name: string }
  | { kind: "limit"; name: "nodes" | "depth" }
  | { kind: "motion" }
  | { kind: "nested-button" };

export type ParsedStatusTemplate = { nodes: StatusTemplateNode[]; issues: StatusTemplateIssue[] };

/* ── 글자 ──────────────────────────────────────────────────────────────── */

/** 이름 있는 문자 참조. 이름은 제작자가 쓴 글이라 Map으로 찾는다(&constructor; 가 함수 글로 바뀌지 않게). */
const NAMED_ENTITIES = new Map<string, string>(
  Object.entries({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  middot: "·",
  bull: "•",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  times: "×",
  divide: "÷",
  copy: "©",
  reg: "®",
  trade: "™",
  deg: "°",
  hearts: "♥",
  star: "☆",
  starf: "★",
  larr: "←",
  rarr: "→",
  uarr: "↑",
  darr: "↓",
  check: "✓",
  cross: "✗",
  }),
);

/** HTML 문자 참조를 글자로 (모르는 이름은 그대로 둔다) */
export function decodeEntities(text: string) {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});?/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      // 널·제어 문자·서러게이트·범위 밖은 대체 문자로
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) || (code < 32 && code !== 9 && code !== 10)) {
        return "�";
      }
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES.get(ref.toLowerCase()) ?? whole;
  });
}

/* ── 스타일 ────────────────────────────────────────────────────────────── */

/** style 속성 하나를 허용한 선언만 남긴 목록으로. 버린 속성 이름은 dropped에 넣는다 */
/** dropped(name, 값 때문인지): 속성은 되지만 값(url() 등)이 막혀 뺀 것이면 두 번째 인자가 true */
export function parseStyle(raw: string, dropped: (name: string, badValue?: boolean) => void, motion?: (value: string) => void): [string, string][] {
  const out: [string, string][] = [];
  for (const piece of decodeEntities(raw).split(";")) {
    const colon = piece.indexOf(":");
    if (colon < 0) {
      if (piece.trim()) dropped(piece.trim().slice(0, 30));
      continue;
    }
    const name = piece.slice(0, colon).trim().toLowerCase();
    let value = piece.slice(colon + 1).trim();
    if (!name || !value) continue;
    if (name === "animation" && motion) {
      motion(value);
      continue;
    }
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/!\s*important\s*$/i, "").trim();
    if (!(STYLE_PROPS.has(name) || CUSTOM_PROP.test(name))) {
      dropped(name);
      continue;
    }
    // {{…}} 자리는 숫자로 채워지므로 0으로 두고 값을 검사한다.
    const probe = value.replace(PLACEHOLDER_RE, "0");
    if (UNSAFE_VALUE.test(probe) || value.length > 300) {
      dropped(name, true);
      continue;
    }
    if (name === "position" && !POSITION_VALUES.has(probe.toLowerCase())) {
      dropped(`${name}: ${probe}`);
      continue;
    }
    if (name === "display" && !DISPLAY_VALUES.has(probe.toLowerCase())) {
      dropped(`${name}: ${probe}`);
      continue;
    }
    out.push([name, value]);
  }
  return out;
}

/** 스타일 속성 이름 → React style 키 (사용자 정의 속성은 그대로, -webkit-은 Webkit…) */
export function styleKey(name: string) {
  if (name.startsWith("--")) return name;
  const camel = name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  return camel.startsWith("Webkit") ? camel : camel.replace(/^webkit/, "Webkit");
}

/* ── 읽기 ──────────────────────────────────────────────────────────────── */

type RawAttr = [name: string, value: string];

/** 여는 태그의 속성들을 읽는다 (i: 태그 이름 바로 뒤). end는 > 다음 자리, selfClosing은 />로 끝났는지 */
function readAttrs(source: string, from: number): { attrs: RawAttr[]; end: number; selfClosing: boolean } {
  const attrs: RawAttr[] = [];
  let i = from;
  const n = source.length;
  for (;;) {
    while (i < n && /[\s/]/.test(source[i]) && !(source[i] === "/" && source[i + 1] === ">")) i++;
    if (i >= n) return { attrs, end: n, selfClosing: false };
    if (source[i] === ">") return { attrs, end: i + 1, selfClosing: false };
    if (source[i] === "/" && source[i + 1] === ">") return { attrs, end: i + 2, selfClosing: true };
    let name = "";
    while (i < n && !/[\s=>/]/.test(source[i])) name += source[i++];
    while (i < n && /\s/.test(source[i])) i++;
    let value = "";
    if (source[i] === "=") {
      i++;
      while (i < n && /\s/.test(source[i])) i++;
      const quote = source[i];
      if (quote === '"' || quote === "'") {
        const close = source.indexOf(quote, i + 1);
        value = close < 0 ? source.slice(i + 1) : source.slice(i + 1, close);
        i = close < 0 ? n : close + 1;
      } else {
        while (i < n && !/[\s>]/.test(source[i])) value += source[i++];
      }
    }
    if (name) attrs.push([name.toLowerCase(), value]);
  }
}

type Open = { tag: string; el: StatusTemplateElement | null; parent: Open | null; depth: number; inButton: boolean };

/**
 * 디자인 HTML을 허용한 것만 남긴 트리로 읽는다. 브라우저 파서처럼 너그럽게 읽되(닫지 않은 태그는 부모가 닫힐 때 닫는다),
 * 모르는 것은 모두 버린다: 내용째 버리는 태그(script·svg …), 껍데기만 버리고 안의 글은 남기는 태그(a·font·form …).
 * 글자 수 한도를 넘는 몫은 읽지 않는다.
 */
export function parseStatusTemplate(html: string, allowRepeat = false): ParsedStatusTemplate {
  const source = html.slice(0, STATUS_TEMPLATE_LIMITS.chars);
  const issues: StatusTemplateIssue[] = [];
  const seen = new Set<string>();
  const issue = (item: StatusTemplateIssue) => {
    const key = `${item.kind}:${"name" in item ? item.name : ""}`;
    if (seen.has(key) || (item.kind !== "limit" && seen.size >= 40)) return;
    seen.add(key);
    issues.push(item);
  };

  const definitions = new Map<string, StatusMotion["frames"]>();
  // 앞에 나온 요소도 뒤에 정의된 @keyframes를 쓸 수 있게 트리 완성 뒤 연결한다.
  const pending = new Map<StatusTemplateElement, string>();
  const roots: StatusTemplateNode[] = [];
  const root: Open = { tag: "#root", el: null, parent: null, depth: 0, inButton: false };
  let current = root;
  let count = 0;
  let full = false;

  /** 지금 자리에 넣을 자식 목록 (버린 껍데기 태그는 위로 올라가 가장 가까운 그린 요소에 넣는다) */
  const childrenOf = (open: Open): StatusTemplateNode[] => {
    for (let o: Open | null = open; o; o = o.parent) {
      if (o.el) return (o.el.c ??= []);
      if (o === root) return roots;
    }
    return roots;
  };
  const drawnParentTag = (open: Open) => {
    for (let o: Open | null = open; o; o = o.parent) if (o.el) return o.el.t;
    return null;
  };

  const pushNode = (node: StatusTemplateNode) => {
    if (full) return;
    if (++count > STATUS_TEMPLATE_LIMITS.nodes) {
      full = true;
      issue({ kind: "limit", name: "nodes" });
      return;
    }
    childrenOf(current).push(node);
  };

  const pushText = (raw: string) => {
    if (!raw) return;
    const text = decodeEntities(raw);
    const parentTag = drawnParentTag(current);
    if (parentTag && TABLE_PARTS.has(parentTag) && !text.trim()) return;
    if (!text) return;
    const list = childrenOf(current);
    const last = list[list.length - 1];
    if (typeof last === "string") list[list.length - 1] = last + text;
    else pushNode(text);
  };

  const closeTo = (target: Open) => {
    current = target.parent ?? root;
  };

  let i = 0;
  const n = source.length;
  while (i < n && !full) {
    const lt = source.indexOf("<", i);
    if (lt < 0) {
      pushText(source.slice(i));
      break;
    }
    if (lt > i) pushText(source.slice(i, lt));
    i = lt;

    // 주석·선언·처리 지시
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (source[i + 1] === "!" || source[i + 1] === "?") {
      const end = source.indexOf(">", i);
      i = end < 0 ? n : end + 1;
      continue;
    }

    // 닫는 태그
    const close = /^<\/([A-Za-z][A-Za-z0-9-]*)/.exec(source.slice(i, i + 40));
    if (close) {
      const gt = source.indexOf(">", i + close[0].length);
      i = gt < 0 ? n : gt + 1;
      const name = close[1].toLowerCase();
      for (let o: Open | null = current; o && o !== root; o = o.parent) {
        if (o.tag === name) {
          closeTo(o);
          break;
        }
      }
      continue;
    }

    // 여는 태그
    const open = /^<([A-Za-z][A-Za-z0-9-]*)/.exec(source.slice(i, i + 40));
    if (!open) {
      pushText("<");
      i += 1;
      continue;
    }
    const name = open[1].toLowerCase();
    const { attrs, end, selfClosing } = readAttrs(source, i + open[0].length);
    i = end;

    if (DROP_WITH_CONTENT.has(name) || VOID.has(name) && !DRAWN.has(name)) {
      if (name !== "style" || selfClosing) issue({ kind: "tag", name });
      if (VOID.has(name) || selfClosing) continue;
      // 닫는 태그까지 내용을 통째로 건너뛴다 (같은 태그가 안에 겹쳐 있으면 짝을 맞춘다).
      const closeRe = new RegExp(`<(/?)${name}(?=[\\s/>])[^>]*>`, "gi");
      closeRe.lastIndex = i;
      let depth = 1;
      let found = -1;
      let contentEnd = -1;
      for (let m = closeRe.exec(source); m; m = closeRe.exec(source)) {
        if (RAW_TEXT.has(name) && !m[1]) continue;
        depth += m[1] ? -1 : 1;
        if (depth === 0) {
          contentEnd = m.index;
          found = m.index + m[0].length;
          break;
        }
      }
      if (name === "style") {
        const rules = !attrs.length && found > 0 ? readKeyframes(source.slice(i, contentEnd)) : null;
        if (!rules || definitions.size + rules.size > MOTION_LIMITS.definitions || [...rules.keys()].some((key) => definitions.has(key))) {
          issue({ kind: "motion" });
        } else {
          for (const [key, frames] of rules) definitions.set(key, frames);
        }
      }
      i = found < 0 ? n : found;
      continue;
    }

    const drawnTag = DRAWN.has(name) ? (name as StatusTemplateTag) : AS_DIV.has(name) ? "div" : null;
    // 닫지 않고 이어 쓴 목록·표 칸은 브라우저처럼 앞의 것을 닫는다 (<li>가<li>나, <td>1<td>2).
    const implied = IMPLIED_CLOSE.get(name);
    if (implied) while (current !== root && implied.includes(current.tag)) closeTo(current);
    const depth = current.depth + 1;
    if (!drawnTag) {
      // 모르는 껍데기(a·font·label·form …): 태그는 버리고 안의 글은 남긴다.
      issue({ kind: "tag", name });
      if (selfClosing) continue;
      current = { tag: name, el: null, parent: current, depth: current.depth, inButton: current.inButton };
      continue;
    }
    if (depth > STATUS_TEMPLATE_LIMITS.depth) {
      issue({ kind: "limit", name: "depth" });
      if (!selfClosing && !VOID.has(name)) current = { tag: name, el: null, parent: current, depth: current.depth, inButton: current.inButton };
      continue;
    }
    if (drawnTag === "button" && current.inButton) {
      // 버튼 안 버튼은 껍데기만 버린다.
      issue({ kind: "nested-button" });
      if (!selfClosing) current = { tag: name, el: null, parent: current, depth: current.depth, inButton: true };
      continue;
    }

    const el: StatusTemplateElement = { t: drawnTag };
    const cleaned = cleanAttrs(drawnTag, attrs, issue, (value) => pending.set(el, value), allowRepeat);
    if (cleaned) el.a = cleaned;

    // 표 안에 바로 쓴 tr은 tbody로 감싼다 (브라우저 파서와 같은 모양).
    if (drawnTag === "tr" && drawnParentTag(current) === "table") {
      const list = childrenOf(current);
      let body = list[list.length - 1];
      if (!body || typeof body === "string" || body.t !== "tbody") {
        body = { t: "tbody" };
        pushNode(body);
      }
      if (full) break;
      current = { tag: "tbody", el: body, parent: current, depth, inButton: current.inButton };
    }

    pushNode(el);
    if (full) break;
    if (VOID.has(drawnTag) || selfClosing) continue;
    current = { tag: name, el, parent: current, depth: current.depth + 1, inButton: current.inButton || drawnTag === "button" };
  }

  let animated = 0;
  for (const [el, value] of pending) {
    const motion = resolveMotion(value, definitions);
    if (!motion || animated >= MOTION_LIMITS.elements) {
      issue({ kind: "motion" });
      continue;
    }
    (el.a ??= {}).motion = motion;
    animated++;
  }
  return { nodes: roots, issues };
}

/** 태그마다 허용한 속성만 남긴다 */
function cleanAttrs(tag: StatusTemplateTag, attrs: RawAttr[], issue: (item: StatusTemplateIssue) => void, motion: (value: string) => void, allowRepeat: boolean): StatusTemplateAttrs | undefined {
  const out: StatusTemplateAttrs = {};
  for (const [name, rawValue] of attrs) {
    const value = decodeEntities(rawValue);
    switch (name) {
      case "style": {
        const style = parseStyle(rawValue, (prop, badValue) => issue({ kind: badValue ? "style-value" : "style", name: prop }), motion);
        if (style.length) out.style = style;
        break;
      }
      case "title":
        if (value.trim()) out.title = value.trim().slice(0, 200);
        break;
      case "aria-label":
        if (value.trim()) out.label = value.trim().slice(0, 200);
        break;
      case "data-repeat":
        if (allowRepeat && tag === "div") out.repeat = true;
        else issue({ kind: "attr", name });
        break;
      case "data-tab":
        if (value.trim()) out.tab = value.trim().slice(0, STATUS_TEMPLATE_LIMITS.tab);
        break;
      case "data-command":
        if (tag === "button") {
          const command = value.replace(/^[/／\s]+/, "").replace(/\s+/g, "").slice(0, STATUS_TEMPLATE_LIMITS.command);
          if (command) out.command = command;
        } else issue({ kind: "attr", name });
        break;
      case "open":
        if (tag === "details") out.open = true;
        else issue({ kind: "attr", name });
        break;
      case "colspan":
      case "rowspan": {
        const span = Math.trunc(Number(value));
        if ((tag === "td" || tag === "th") && span >= 1 && span <= 20) out[name === "colspan" ? "colSpan" : "rowSpan"] = span;
        else issue({ kind: "attr", name });
        break;
      }
      // 버튼 종류·비활성은 화면이 정한다
      case "type":
      case "disabled":
        if (tag !== "button") issue({ kind: "attr", name });
        break;
      default:
        if ((tag === "meter" || tag === "progress") && (NUMBER_ATTRS as readonly string[]).includes(name) && NUMBER_ATTR.test(value)) {
          if (tag === "progress" && name !== "value" && name !== "max") issue({ kind: "attr", name });
          else out[name as (typeof NUMBER_ATTRS)[number]] = value.trim();
        } else issue({ kind: "attr", name });
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/* ── 채우기 ────────────────────────────────────────────────────────────── */

/** 값의 첫 숫자 (없으면 null). 너무 큰 값은 잘라 화면이 터지지 않게 한다 */
export function firstNumber(value: string | undefined | null): number | null {
  const match = /-?\d+(?:\.\d+)?/.exec((value ?? "").replace(/,/g, ""));
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? Math.max(-1_000_000, Math.min(1_000_000, number)) : null;
}

/** {{이름}}을 찾는 함수: 이름 → 값 (모르는 이름은 undefined) */
export type StatusTemplateLookup = (name: string) => string | undefined;

/** 글 조각의 {{…}}를 값으로 채운다 (모르는 이름은 기본값, 없으면 빈 글) */
export function fillTemplateText(text: string, lookup: StatusTemplateLookup) {
  if (!text.includes("{{")) return text;
  return text.replace(PLACEHOLDER_RE, (_, name: string, fallback?: string) => {
    const value = lookup(name.trim());
    return value ? value : (fallback ?? "").trim();
  });
}

/** 숫자 자리의 {{…}}를 값의 첫 숫자로 채운다 (값에 숫자가 없으면 기본값의 숫자, 그것도 없으면 0) */
export function fillTemplateNumber(text: string, lookup: StatusTemplateLookup) {
  if (!text.includes("{{")) return text;
  return text.replace(PLACEHOLDER_RE, (_, name: string, fallback?: string) => {
    const number = firstNumber(lookup(name.trim())) ?? firstNumber(fallback) ?? 0;
    return String(number);
  });
}

/** 트리를 돌며 쓰인 {{이름}}들 (char·user 제외, 쓴 순서·한 번씩). 제작 화면이 없는 항목 이름을 알린다 */
export function templatePlaceholders(nodes: readonly StatusTemplateNode[]): string[] {
  const names: string[] = [];
  const add = (text: string | undefined) => {
    if (!text?.includes("{{")) return;
    for (const match of text.matchAll(PLACEHOLDER_RE)) {
      const name = match[1].trim();
      if (!/^(char|user)$/i.test(name) && !names.includes(name)) names.push(name);
    }
  };
  const walk = (list: readonly StatusTemplateNode[]) => {
    for (const node of list) {
      if (typeof node === "string") {
        add(node);
        continue;
      }
      const a = node.a;
      if (a) {
        a.style?.forEach(([, value]) => add(value));
        add(a.title);
        add(a.label);
        add(a.tab);
        NUMBER_ATTRS.forEach((key) => add(a[key]));
      }
      if (node.c) walk(node.c);
    }
  };
  walk(nodes);
  return names;
}

/** 트리의 단축어 버튼 이름들 (쓴 순서·한 번씩) */
export function templateCommands(nodes: readonly StatusTemplateNode[]): string[] {
  const names: string[] = [];
  const walk = (list: readonly StatusTemplateNode[]) => {
    for (const node of list) {
      if (typeof node === "string") continue;
      if (node.a?.command && !names.includes(node.a.command)) names.push(node.a.command);
      if (node.c) walk(node.c);
    }
  };
  walk(nodes);
  return names;
}

/** 트리에서 화면·보조기기에 나오는 글 (심사용). 블록 사이는 줄을 바꾸고, max를 주면 그 글자까지.
 * 기본은 자르지 않는다: 심사에서 앞부분만 보면 display:none 덩어리로 앞을 채우고 뒤에 문제 글을 숨길 수 있다.
 * 트리는 30,000자·요소 3,000개 안이라 전부 읽어도 크기가 정해져 있다. */
export function templateText(nodes: readonly StatusTemplateNode[], max = Number.POSITIVE_INFINITY): string {
  const BLOCK = new Set<string>(["div", "li", "dt", "dd", "tr", "caption", "details", "summary", "pre", "hr", "br", "table", "ul", "ol", "dl"]);
  let out = "";
  const walk = (list: readonly StatusTemplateNode[]) => {
    for (const node of list) {
      if (out.length >= max) return;
      if (typeof node === "string") {
        out += node.replace(/\s+/g, " ");
        continue;
      }
      if (BLOCK.has(node.t)) out += "\n";
      if (node.a?.tab) out += `[${node.a.tab}] `;
      if (node.a?.title) out += `${node.a.title} `;
      if (node.a?.label) out += `${node.a.label} `;
      if (node.t === "button") out += node.a?.command ? `[/${node.a.command}] ` : "";
      if (node.t === "td" || node.t === "th") out += " ";
      if (node.c) walk(node.c);
      if (BLOCK.has(node.t)) out += "\n";
    }
  };
  walk(nodes);
  return out
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, max);
}

/** 제작 화면에 보여 줄 문구 */
export function templateIssueText(item: StatusTemplateIssue): string {
  switch (item.kind) {
    case "tag":
      return `<${item.name}> 태그는 쓸 수 없어서 뺐어요`;
    case "attr":
      return item.name === "class" || item.name === "id"
        ? `${item.name} 속성은 쓸 수 없어요. 모양은 style 속성으로 적어 주세요`
        : `${item.name} 속성은 쓸 수 없어서 뺐어요`;
    case "style":
      return `스타일 ${item.name}은(는) 쓸 수 없어서 뺐어요`;
    case "style-value":
      return `스타일 ${item.name}의 값에 url()·image() 같은 외부 그림이나 \\·@·{ } 같은 글자를 쓸 수 없어서 뺐어요`;
    case "limit":
      return item.name === "nodes"
        ? `요소가 너무 많아 ${STATUS_TEMPLATE_LIMITS.nodes.toLocaleString()}개 뒤는 보이지 않아요`
        : `${STATUS_TEMPLATE_LIMITS.depth}단계보다 깊게 겹친 요소는 보이지 않아요`;
    case "motion":
      return "지원하지 않는 움직임을 뺐어요. style 태그에는 @keyframes만 넣고, 효과 이름과 시간·속성은 쓰는 법을 확인해 주세요.";
    case "nested-button":
      return "버튼 안에 넣은 버튼은 글로만 보여요";
  }
}
