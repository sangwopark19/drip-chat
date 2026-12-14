import type { CharacterImage } from "@/db/schema";

/*
 * 캐릭터 답변 본문 마크다운 (서버·클라이언트 공용)
 *
 * 화면은 이 구조로 React 요소를 만들고 HTML 문자열을 쓰지 않으므로, 본문에 든 HTML은 글자 그대로 보인다.
 *
 *   **굵게**  *지문*  "대사"  `코드`  ```코드 블록```  > 인용  | 표 |  ---(구분선)  # 제목
 *   대사 따옴표는 "…"·“…”·「…」·『…』 를 모두 받는다.
 *   img:코드 · img:[코드]   캐릭터 에셋 이미지 (characters.images[].code)
 *   ![설명](주소)           허용 목록 주소만 보여 주고 나머지는 숨긴다
 *
 * 목록·취소선(~~) 같은 나머지 문법은 글자 그대로 두고, 링크는 글자만 남긴다(주소로 이동시키지 않는다).
 * 스트리밍 중 아직 닫히지 않은 *지문*·"대사"·**굵게**는 줄 끝까지 그 모양으로 보여 준다.
 */

export type MdInline =
  | { type: "text"; text: string }
  | { type: "strong" | "narration" | "dialogue"; children: MdInline[] }
  | { type: "code"; text: string }
  | MdImage;

export type MdImage = { type: "image"; src: string; alt: string; assetId?: string };

export type TableAlign = "left" | "center" | "right" | null;

export type MdBlock =
  | { type: "paragraph"; children: MdInline[] }
  | { type: "heading"; level: number; children: MdInline[] }
  | { type: "hr" }
  | { type: "quote"; children: MdBlock[] }
  | { type: "list"; ordered: boolean; items: MdInline[][] }
  | { type: "code"; text: string }
  | { type: "table"; align: TableAlign[]; head: MdInline[][]; rows: MdInline[][][] };

/** 이미지 코드로 부를 수 있는 캐릭터 에셋 */
export type ImageAsset = { id: string; code: string; url: string; alt: string };

/** 본문 이미지 설정 */
export type BodyImages = {
  /** 공개 첫 장면은 주소 대신 에셋 코드만 허용한다. */
  codesOnly?: boolean;
  /** 비공개 코드를 포함한 경계 판정용 목록. 표시 대상은 assets로만 확인한다. */
  codeBoundaries?: readonly string[];
  assets: readonly ImageAsset[];
  /** ![](주소) 허용 목록: 이 문자열로 시작하는 주소만 보여 준다 (에셋 주소는 늘 허용) */
  allowedPrefixes: readonly string[];
  /** 답변 하나에 보여 줄 최대 장수 (0이면 이미지를 모두 숨긴다) */
  max: number;
};

export type MarkdownOptions = {
  document?: boolean;
  /** 작품 소개는 목록과 정확한 이미지 코드 비교를 함께 쓴다. */
  introduction?: boolean;
  /** 없으면 이미지·링크 문법을 글자 그대로 둔다 (사용자가 쓴 메시지) */
  images?: BodyImages;
};

/** 한 답변을 여러 조각으로 나눠 읽을 때(본문 사이 장면 이미지) 이미지 장수를 이어서 센다. */
export type ParseState = { images: number; missing?: number; overflow?: number };

/** 이미지 코드: 글자·숫자·_·- 최대 30자. 대소문자는 구분하지 않는다. */
export const IMAGE_CODE_MAX = 30;
export const IMAGE_CODE_RE = /^[\p{L}\p{N}_-]+$/u;

/** 멀티 이미지를 켰을 때도 답변 하나에 이만큼만 보여 준다 (모델이 같은 코드를 끝없이 반복하는 경우 대비). */
export const MULTI_IMAGE_MAX = 10;

/** 이 사이트가 직접 서빙하는 이미지 경로 (업로드 로컬 저장소, 시드 이미지) */
export const SITE_IMAGE_PREFIXES = ["/files/", "/seed/"] as const;

export const NO_BODY_IMAGES: BodyImages = { assets: [], allowedPrefixes: [], max: 0 };

/** 코드가 있는 에셋 → 본문 이미지 목록 */
export function imageAssets(images: readonly CharacterImage[]): ImageAsset[] {
  return images
    .filter((i) => i.code?.trim())
    .map((i) => ({ id: i.id, code: i.code!.trim(), url: i.url, alt: i.emotion.trim() }));
}

/** 방 설정(채팅 이미지·멀티 이미지)에 따른 본문 이미지 설정. 서버(해금)와 화면이 같은 규칙을 쓴다. */
export function bodyImageOptions(
  images: readonly CharacterImage[],
  allowedPrefixes: readonly string[],
  room: { imagesEnabled: boolean; multiImage: boolean },
): BodyImages {
  return {
    assets: imageAssets(images),
    allowedPrefixes,
    max: !room.imagesEnabled ? 0 : room.multiImage ? MULTI_IMAGE_MAX : 1,
  };
}

// ── 이미지 주소 허용 목록 ────────────────────────────────────────────────

const DUMMY_ORIGIN = "https://relative.invalid";

/**
 * 허용 목록에 든 주소면 정규화한 주소를, 아니면 null.
 * 상대 주소는 이 사이트 경로(/files/ 등)만, 절대 주소는 https 이면서 허용 접두어로 시작해야 한다.
 * `..`·인코딩된 점 같은 경로 우회는 URL 정규화 뒤 다시 접두어를 확인해 막는다.
 */
export function allowedImageUrl(raw: string, allowedPrefixes: readonly string[]): string | null {
  const src = raw.trim();
  // 공백·제어 문자·역슬래시·프로토콜 상대 주소(//host)는 받지 않는다.
  if (!src || /[\s\\\u0000-\u001f\u007f]/.test(src) || src.startsWith("//")) return null;
  let url: URL;
  try {
    url = new URL(src, DUMMY_ORIGIN);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.origin === DUMMY_ORIGIN) {
    if (!src.startsWith("/")) return null;
    const path = `${url.pathname}${url.search}`;
    return allowedPrefixes.some((p) => p.startsWith("/") && path.startsWith(p)) ? path : null;
  }
  if (url.protocol !== "https:") return null;
  return allowedPrefixes.some((p) => p.startsWith("https://") && url.href.startsWith(p)) ? url.href : null;
}

// ── 블록 ──────────────────────────────────────────────────────────────

const FENCE_OPEN_RE = /^ {0,3}(`{3,})[^`]*$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,})[ \t]*$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
// `>_<` 같은 이모티콘이 인용이 되지 않게 > 뒤에 공백이나 줄 끝이 와야 한다.
const QUOTE_RE = /^ {0,3}>(?:[ \t]|$)/;
const DELIMITER_CELL_RE = /^:?-+:?$/;
const MAX_DEPTH = 6;

export function parseMarkdown(text: string, options: MarkdownOptions = {}, state: ParseState = { images: 0 }): MdBlock[] {
  const source = options.images && !options.images.codesOnly && !options.introduction && !options.document ? dropIncompleteTail(text) : text;
  return parseBlocks(source.split(/\r?\n/), { options, state, depth: 0 });
}

type Ctx = { options: MarkdownOptions; state: ParseState; depth: number; noDialogue?: boolean };

const LIST_RE = /^ {0,3}([-+*]|\d+\.)[ \t]+(.+)$/;

function parseBlocks(lines: string[], ctx: Ctx): MdBlock[] {
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      // 닫는 줄이 없으면(스트리밍 중) 끝까지 코드로 본다.
      while (i < lines.length) {
        const close = FENCE_CLOSE_RE.exec(lines[i]);
        if (close && close[1].length >= fence[1].length) {
          i++;
          break;
        }
        body.push(lines[i++]);
      }
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    if (HR_RE.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }
    const heading = HEADING_RE.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, children: parseInline(heading[2], ctx) });
      i++;
      continue;
    }
    if (QUOTE_RE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) inner.push(lines[i++].replace(/^ {0,3}>[ \t]?/, ""));
      blocks.push(
        ctx.depth >= MAX_DEPTH
          ? { type: "paragraph", children: parseInline(inner.join("\n"), ctx) }
          : { type: "quote", children: parseBlocks(inner, { ...ctx, depth: ctx.depth + 1 }) },
      );
      continue;
    }
    const bullet = (ctx.options.introduction || ctx.options.document) && LIST_RE.exec(line);
    if (bullet) {
      const ordered = bullet[1].endsWith(".");
      const items = [];
      while (i < lines.length) {
        const item = LIST_RE.exec(lines[i]);
        if (!item || item[1].endsWith(".") !== ordered || HR_RE.test(lines[i])) break;
        items.push(parseInline(item[2], ctx));
        i++;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }
    const table = tableAt(lines, i);
    if (table) {
      const rows: MdInline[][][] = [];
      i += 2;
      const parseHead = () => table.head.map((cell) => parseInline(cell, ctx));
      const head = ctx.options.introduction ? parseHead() : null;
      while (i < lines.length && lines[i].includes("|") && !startsBlock(lines, i, ctx)) {
        const cells = splitRow(lines[i++]);
        // 문서·소개에서 머리글보다 긴 행은 남는 내용을 마지막 칸에 붙여 원문을 보존한다.
        if ((ctx.options.document || ctx.options.introduction) && cells.length > table.align.length) {
          const last = table.align.length - 1;
          cells[last] = cells.slice(last).join(" | ");
        }
        rows.push(table.align.map((_, c) => parseInline(cells[c] ?? "", ctx)));
      }
      blocks.push({ type: "table", align: table.align, head: head ?? parseHead(), rows });
      continue;
    }
    const para: string[] = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines, i, ctx)) para.push(lines[i++]);
    blocks.push({ type: "paragraph", children: parseInline(para.join("\n"), ctx) });
  }
  return blocks;
}

/** 문단을 끊고 새 블록을 시작하는 줄인지 */
function startsBlock(lines: string[], i: number, ctx: Ctx) {
  const line = lines[i];
  if ((ctx.options.introduction || ctx.options.document) && LIST_RE.test(line)) return true;
  return FENCE_OPEN_RE.test(line) || HR_RE.test(line) || HEADING_RE.test(line) || QUOTE_RE.test(line) || tableAt(lines, i) !== null;
}

/** i번째 줄이 표 머리줄이고 다음 줄이 구분줄(|---|:-:|)이면 표 정보를 돌려준다. */
function tableAt(lines: string[], i: number): { head: string[]; align: TableAlign[] } | null {
  const header = lines[i];
  const delimiter = lines[i + 1];
  if (!header?.includes("|") || delimiter === undefined) return null;
  const cells = splitRow(delimiter);
  if (!cells.length || !cells.every((c) => DELIMITER_CELL_RE.test(c))) return null;
  const head = splitRow(header);
  if (head.length !== cells.length) return null;
  const align = cells.map((c): TableAlign => {
    const left = c.startsWith(":");
    const right = c.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
  return { head, align };
}

/** 표 한 줄을 칸으로 나눈다. 양 끝의 |는 떼고, \| 는 글자로 둔다. */
function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && row[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (row[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += row[i];
    }
  }
  cells.push(cell.trim());
  return cells;
}

/** 스트리밍 중 아직 덜 온 이미지 문법이 글자로 깜빡이지 않게 본문 끝에서 뗀다. */
function dropIncompleteTail(text: string) {
  return text.replace(/!\[[^\]\n]*(?:\](?:\([^)\n]*)?)?$/, "").replace(/(^|[^\p{L}\p{N}_])img:(?:\[[^\]\n]*)?$/iu, "$1");
}

// ── 인라인 ────────────────────────────────────────────────────────────

const ESCAPABLE = new Set("\\`*_{}[]()#+-.!|>\"~");
const MD_IMAGE_RE = /!\[([^\]\n]*)\]\(\s*<?([^\s)>]+)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/y;
const MD_LINK_RE = /\[([^\]\n]+)\]\(\s*<?[^\s)>]*>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/y;
const IMG_BRACKET_RE = /img:\[([^\]\n]{1,40})\]/iy;
const IMG_BARE_RE = /img:([\p{L}\p{N}_-]{1,40})/iuy;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
/** 대사 여는 따옴표 → 닫는 따옴표 */
export const DIALOGUE_QUOTES: Readonly<Record<string, string>> = { '"': '"', "“": "”", "「": "」", "『": "』" };
const BR_RE = /<br\s*\/?>/iy;

function parseInline(text: string, ctx: Ctx): MdInline[] {
  const out: MdInline[] = [];
  let prevEndsWithImage = false;
  let first = true;
  for (const line of text.split("\n")) {
    const nodes = parseLine(line, ctx);
    // 숨긴 이미지만 있던 줄은 빈 줄로 남기지 않는다.
    if (line.trim() && nodes.every((n) => n.type === "text" && !n.text.trim())) continue;
    const content = nodes.filter((n) => n.type !== "text" || n.text.trim());
    // 이미지는 한 줄을 차지하므로 그 앞뒤 줄바꿈은 빈 줄이 되지 않게 뺀다.
    if (!first && !prevEndsWithImage && content[0]?.type !== "image") pushText(out, "\n");
    for (const node of nodes) {
      if (node.type === "text") pushText(out, node.text);
      else out.push(node);
    }
    prevEndsWithImage = content[content.length - 1]?.type === "image";
    first = false;
  }
  return out;
}

function pushText(out: MdInline[], text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === "text") last.text += text;
  else out.push({ type: "text", text });
}

function parseLine(line: string, ctx: Ctx): MdInline[] {
  const out: MdInline[] = [];
  if (ctx.depth >= MAX_DEPTH) {
    pushText(out, line);
    return out;
  }
  const inner = (s: string, extra?: Partial<Ctx>) => parseLine(s, { ...ctx, depth: ctx.depth + 1, ...extra });
  const images = ctx.options.images;
  let i = 0;
  while (i < line.length) {
    const c = line[i];

    if (c === "\\" && i + 1 < line.length && ESCAPABLE.has(line[i + 1])) {
      pushText(out, line[i + 1]);
      i += 2;
      continue;
    }

    if (c === "`") {
      // 같은 길이의 백틱으로 닫는다 (``a`b`` 처럼 안에 백틱이 든 코드).
      let run = 1;
      while (line[i + run] === "`") run++;
      const fence = "`".repeat(run);
      let end = line.indexOf(fence, i + run);
      while (end > 0 && line[end + run] === "`") end = line.indexOf(fence, end + run + 1);
      if (end > i + run) {
        out.push({ type: "code", text: line.slice(i + run, end).replace(/^ (.*) $/, "$1") });
        i = end + run;
      } else {
        pushText(out, fence);
        i += run;
      }
      continue;
    }

    if (images && c === "<") {
      BR_RE.lastIndex = i;
      const m = BR_RE.exec(line);
      if (m) {
        pushText(out, "\n");
        i += m[0].length;
        continue;
      }
    }

    if (images && c === "!" && line[i + 1] === "[") {
      MD_IMAGE_RE.lastIndex = i;
      const m = MD_IMAGE_RE.exec(line);
      if (m) {
        // ![](img:코드)는 에셋, 에셋 주소는 그대로, 나머지 주소는 허용 목록에 있을 때만 보여 준다.
        const src = m[2];
        const code = /^img:\[?([^\]]+)\]?$/i.exec(src)?.[1];
        const asset = code ? findAsset(images.assets, code) : !images.codesOnly && images.assets.find((a) => a.url === src);
        const url = asset || code || images.codesOnly ? null : allowedImageUrl(src, images.allowedPrefixes);
        addImage(out, ctx, asset ? assetImage(asset) : url ? { type: "image", src: url, alt: m[1].trim() } : null);
        i += m[0].length;
        continue;
      }
    }

    if (images && c === "[") {
      MD_LINK_RE.lastIndex = i;
      const m = MD_LINK_RE.exec(line);
      if (m) {
        out.push(...inner(m[1]));
        i += m[0].length;
        continue;
      }
    }

    if (images && (c === "i" || c === "I") && (i === 0 || !WORD_CHAR_RE.test(line[i - 1]))) {
      IMG_BRACKET_RE.lastIndex = i;
      const bracket = IMG_BRACKET_RE.exec(line);
      if (bracket) {
        addImage(out, ctx, assetImage(findAsset(images.assets, bracket[1])));
        i += bracket[0].length;
        continue;
      }
      IMG_BARE_RE.lastIndex = i;
      const bare = IMG_BARE_RE.exec(line);
      if (bare) {
        // 코드 뒤에 글자가 붙어 오면(img:웃음그녀가) 아는 코드 중 가장 긴 앞부분만 코드로 본다.
        const run = bare[1];
        const code = longestPrefixCode(images, run);
        addImage(out, ctx, assetImage(code ? findAsset(images.assets, code) : null));
        i += bare[0].length;
        if (code && code.length < run.length) pushText(out, run.slice(code.length));
        continue;
      }
    }

    if (c === "*") {
      if (line.startsWith("***", i)) {
        const end = line.indexOf("***", i + 3);
        if (end > i + 3) {
          out.push({ type: "strong", children: [{ type: "narration", children: inner(line.slice(i + 3, end), { noDialogue: true }) }] });
          i = end + 3;
          continue;
        }
      }
      if (line.startsWith("**", i)) {
        const end = line.indexOf("**", i + 2);
        if (end === i + 2) {
          pushText(out, "****");
          i += 4;
          continue;
        }
        const close = end > 0 ? end : line.length;
        out.push({ type: "strong", children: inner(line.slice(i + 2, close)) });
        i = end > 0 ? end + 2 : line.length;
        continue;
      }
      const end = narrationEnd(line, i + 1);
      const body = line.slice(i + 1, end);
      if (!body) {
        pushText(out, "*");
        i++;
        continue;
      }
      out.push({ type: "narration", children: inner(body, { noDialogue: true }) });
      i = end < line.length ? end + 1 : line.length;
      continue;
    }

    if (!ctx.options.document && !ctx.noDialogue && DIALOGUE_QUOTES[c]) {
      const closeChar = DIALOGUE_QUOTES[c];
      const end = line.indexOf(closeChar, i + 1);
      const close = end > 0 ? end : line.length;
      const children: MdInline[] = [{ type: "text", text: c }];
      for (const node of inner(line.slice(i + 1, close), { noDialogue: true })) {
        if (node.type === "text") pushText(children, node.text);
        else children.push(node);
      }
      if (end > 0) pushText(children, closeChar);
      out.push({ type: "dialogue", children });
      i = close + (end > 0 ? 1 : 0);
      continue;
    }

    pushText(out, c);
    i++;
  }
  return out;
}

/** 지문(*…*)을 닫는 별표 위치. 안의 **굵게**는 건너뛰고, 닫는 별표가 없으면 줄 끝. */
function narrationEnd(line: string, from: number) {
  let j = from;
  while (j < line.length) {
    if (line[j] === "\\") {
      j += 2;
      continue;
    }
    if (line[j] === "*") {
      if (line[j + 1] === "*") {
        const close = line.indexOf("**", j + 2);
        if (close > j + 2) {
          j = close + 2;
          continue;
        }
      }
      return j;
    }
    j++;
  }
  return line.length;
}

function findAsset(assets: readonly ImageAsset[], code: string) {
  const key = code.trim().toLowerCase();
  return assets.find((a) => a.code.toLowerCase() === key) ?? null;
}

function longestPrefixCode(images: BodyImages, run: string) {
  const key = run.toLowerCase();
  let best = "";
  for (const item of images.codeBoundaries ?? images.assets) {
    const code = typeof item === "string" ? item : item.code;
    if (code.length > best.length && key.startsWith(code.toLowerCase())) best = code;
  }
  return best;
}

function assetImage(asset: ImageAsset | null): MdImage | null {
  return asset ? { type: "image", src: asset.url, alt: asset.alt, assetId: asset.id } : null;
}

/** 찾은 이미지를 장수 제한 안에서만 넣는다. 못 찾았거나 넘친 이미지는 숨긴다. */
function addImage(out: MdInline[], ctx: Ctx, image: MdImage | null) {
  const limit = ctx.options.images?.max ?? 0;
  if (!image || ctx.state.images >= limit) {
    if (ctx.options.introduction || ctx.options.images?.codesOnly) {
      const field = image ? "overflow" : "missing";
      ctx.state[field] = (ctx.state[field] ?? 0) + 1;
    }
    return;
  }
  ctx.state.images++;
  out.push(image);
}

// ── 도우미 ─────────────────────────────────────────────────────────────

/** 문서에서 실제로 보여 줄 이미지들 (문서 순서) */
export function collectImages(blocks: readonly MdBlock[]): MdImage[] {
  const found: MdImage[] = [];
  const inline = (nodes: readonly MdInline[]) => {
    for (const n of nodes) {
      if (n.type === "image") found.push(n);
      else if ("children" in n) inline(n.children);
    }
  };
  for (const b of blocks) {
    if (b.type === "paragraph" || b.type === "heading") inline(b.children);
    else if (b.type === "quote") found.push(...collectImages(b.children));
    else if (b.type === "list") b.items.forEach(inline);
    else if (b.type === "table") [b.head, ...b.rows].forEach((row) => row.forEach(inline));
  }
  return found;
}

/** 이 본문이 화면에 보여 줄 캐릭터 에셋 ID (비공개 에셋 해금용) */
export function shownAssetIds(body: string, images: BodyImages): string[] {
  return [...new Set(collectImages(parseMarkdown(body, { images })).flatMap((i) => (i.assetId ? [i.assetId] : [])))];
}

/**
 * 미리보기·음성·이미지 프롬프트·답변 길이 차감용 글자: 화면과 같은 규칙으로 읽어 마크다운 기호와 이미지·링크 주소를 걷어낸다.
 * images를 주면 코드 뒤에 붙은 글자(img:웃음그녀가)를 화면처럼 아는 코드만큼만 이미지로 본다.
 */
export function plainText(body: string, images: BodyImages = NO_BODY_IMAGES): string {
  return markdownText(parseMarkdown(body, { images }));
}

export function markdownText(blocks: readonly MdBlock[]): string {
  const inline = (nodes: readonly MdInline[]): string =>
    nodes.map((n) => (n.type === "text" || n.type === "code" ? n.text : n.type === "image" ? "" : inline(n.children))).join("");
  const block = (b: MdBlock): string => {
    switch (b.type) {
      case "paragraph":
      case "heading":
        return inline(b.children);
      case "quote":
        return b.children.map(block).join("\n");
      case "list":
        return b.items.map(inline).join("\n");
      case "code":
        return b.text;
      case "table":
        return [b.head, ...b.rows].map((row) => row.map(inline).join(" ")).join("\n");
      default:
        return "";
    }
  };
  return blocks
    .map((b) => block(b).replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim())
    .filter(Boolean)
    .join("\n\n");
}
