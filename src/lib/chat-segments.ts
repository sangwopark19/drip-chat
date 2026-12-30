import { dropPartialSpeakerMarker, encodeSpeakerMarks, hasSpeakerMarker, splitSpeakerMarks, type SpeakerRoster } from "@/lib/cast-format";
import { DIALOGUE_QUOTES, parseMarkdown, type BodyImages, type MdBlock, type MdImage, type MdInline, type ParseState } from "@/lib/chat-markdown";

/*
 * 채팅 모드 답변 조각 (서버·클라이언트 공용, 순수 함수)
 *
 * 답변 본문을 읽는 순서대로 지문·대사·블록·이미지 조각으로 나눈다. 화면은 지문을 말풍선 밖 흐린 글로,
 * 대사를 캐릭터 얼굴이 붙은 말풍선으로, 표·코드·인용·제목·목록·이미지는 마크다운 그대로 따로 그린다.
 *
 *   *고개를 든다.* "왔네?"   →  지문 "고개를 든다."  ·  대사 "왔네?"
 *
 * 표시 없는 글은 답변 전체를 보고 정한다. 따옴표 대사가 있으면 지문(소설식), 따옴표 없이 *지문*만 있으면
 * 대사(채팅식)로 본다. 지문 표시도 대사 표시도 없는 답변은 null을 돌려주고, 화면은 지금처럼 말풍선 하나로 그린다.
 * 조각은 파서가 만든 인라인 노드를 그대로 나눠 담으므로 글자를 빼거나 겹치지 않는다 (앞뒤 공백만 다듬는다).
 *
 * 화자 명단(SegmentOptions.speakers)을 받은 경우 대사 앞 화자 표시를 읽는다 (lib/cast-format.ts와 같은 줄 규칙).
 *
 *   *문을 연다.* @민재@ "어디 가?" "빨리 와."   →  지문 "문을 연다."  ·  민재 "어디 가?"  ·  민재 "빨리 와."
 *   @서윤@                                       →  (표시만 있는 줄은 다음 줄에 적용)
 *   "매점."                                      →  서윤 "매점."
 *
 * 제작자가 작성한 표시는 그 줄 끝까지(같은 줄의 다음 표시 전까지) 적용하고, 표시만 있는 줄이면 다음 줄에 적용한다. 표시 글자는 어디서도 그리지 않는다:
 * AI 답변은 한 표시를 한 대사에만 쓴다. 대사로 이어지지 않는 표시는 지우고, 표·목록·인용 안의 표시는 `이름: ` 으로 바꾼다. 표시가 없는 답변은 끈 것과 같은 조각이다.
 */

export type NarrationSegment = { type: "narration"; children: MdInline[] };

export type DialogueSegment = {
  type: "dialogue";
  /** 말풍선 글. 따옴표 대사면 여는·닫는 따옴표 글자를 포함한다 (화면은 bubbleInlines로 뗀다) */
  children: MdInline[];
  /** 화자 표시에 쓴 이름(모델이 쓴 그대로). 없으면 미상(제작자가 쓴 첫 대사는 설정 화자). SegmentOptions.speakers를 켰을 때만 읽는다 */
  speaker?: string;
  /** 따옴표로 감싼 대사인지 (표시 없는 글을 대사로 본 경우 false) */
  quoted: boolean;
  /** 스트리밍 중 아직 닫는 따옴표가 오지 않은 대사 */
  open: boolean;
};

export type BlockSegment = { type: "block"; block: MdBlock };
export type ImageSegment = { type: "image"; image: MdImage };
/** 본문 사이 장면 이미지 자리 (SegmentOptions.slotAt) */
export type SlotSegment = { type: "slot" };

export type ChatSegment = NarrationSegment | DialogueSegment | BlockSegment | ImageSegment | SlotSegment;

export type SegmentOptions = {
  /** 표·인용 안에서 말풍선 대신 쓸 공개용 이름 */
  blockSpeaker?: (speaker: string) => string;
  /** 본문 이미지 설정 (MessageBody와 같음). 없으면 이미지 문법을 글자 그대로 둔다 */
  images?: BodyImages;
  /** 이 위치(본문 글자 인덱스)에 장면 이미지 자리 조각을 넣는다 (MessageBody slot과 같은 규칙) */
  slotAt?: number;
  /**
   * 채팅 화자 명단(chatRoster): 대사 앞 화자 표시(@이름@)를 읽어 대사 조각의 speaker로 두고
   * 표시 글자는 그리지 않는다. 어떤 골뱅이가 표시인지는 parseSpeakerMarkers와 같은 규칙으로 줄 전체를 보고 정한다
   * (명단에 있는 이름은 뒤에 지문이 와도·공백이 있어도 읽고, 메일 주소·@아이디는 글자로 둔다).
   * 넘기지 않으면 표시를 읽지 않아 조각이 화자 표시를 넣기 전과 글자 그대로 같다.
   */
  speakers?: SpeakerRoster | null;
  /** AI 답변은 대사마다 명시한 화자만 신뢰한다. 첫 상황의 일반 글은 지문으로 남긴다. */
  source?: "assistant" | "situation" | "opening";
  /** 스트리밍 중이면 본문 끝에 막 연 빈 따옴표를 아직 그리지 않는다 (다음 글자가 오면 말풍선이 된다) */
  streaming?: boolean;
  /**
   * 스트리밍 중 이미 그린 조각의 종류가 뒤에 오는 글자로 바뀌지 않게 한다 (lib/chat-story.ts와 함께 쓴다).
   * 아직 무엇이 될지 모르는 끝 글자는 다음 글자가 올 때까지 빼고, 표시 없이 시작한 글은 지문으로 본다.
   */
  steady?: boolean;
};

/** 목록 줄 (- 항목, + 항목, • 항목, 1. 항목, 1) 항목) */
const LIST_LINE_RE = /^\s*(?:[-+•]|\d{1,3}[.)])\s+\S/;
const WORD_EDGE_RE = /[\p{L}\p{N}]/u;
/** 받는 중인 글 끝에서 아직 무엇이 될지 모르는 글자를 뺀다: 막 연 지문 표시(*), 문장 속 인용일 수 있는 따옴표(그는 "안녕) */
const settledText = (text: string) =>
  text.replace(/(^|\s)\*{1,2}$/, "$1").replace(/([\p{L}\p{N},][ \t]+)["“][^"”\n]*["”]?$/u, "$1");

type Mode = "narration" | "dialogue";

/** 답변 본문 → 채팅 모드 조각. source가 없고 표시도 없으면 이전 호출 규약에 따라 null을 반환한다 */
export function segmentReply(body: string, opts: SegmentOptions = {}): ChatSegment[] | null {
  const options = { images: opts.images };
  // 쓰는 중인 화자 표시(@민)는 아직 그리지 않는다.
  const roster = opts.speakers ?? null;
  const steady = Boolean(opts.streaming && opts.steady);
  const received = roster && opts.streaming ? dropPartialSpeakerMarker(body) : body;
  const text = steady ? settledText(received) : received;
  // 본문을 나눠 읽어도 멀티 이미지 장수 제한은 답변 전체로 센다 (MessageBody와 같음).
  const state: ParseState = { images: 0 };
  // 화자 표시는 마크다운으로 나누기 전에 줄 전체로 정해 경계 글자로 고정한다 (글 노드 끝은 줄 끝이 아니다).
  const read = (t: string) => parseMarkdown(roster ? encodeSpeakerMarks(t, roster) : t, options, state);
  const at = opts.slotAt;
  const parts =
    at === undefined
      ? [read(text)]
      : [read(text.slice(0, at).trimEnd()), read(text.slice(at).trimStart())];

  const paragraphs = parts.flat().flatMap((b) => (isProse(b) ? [pieces(b.children)] : []));
  const hasDialogue = paragraphs.some((ps) => ps.some((p) => p.kind === "dialogue"));
  const hasNarration = paragraphs.some((ps) => ps.some((p) => p.kind === "inline" && isNarrationNode(p.node)));
  // 화자 표시가 있으면 지문·대사 표시가 없어도 나눈다 (말풍선 하나로 그리면 표시 글자가 그대로 보인다).
  const marked = Boolean(roster) && hasSpeakerMarker(text, roster);
  if (!hasDialogue && !hasNarration && !marked && !opts.source) return null;
  // 받는 중에는 따옴표가 뒤에 올 수 있다. 첫 글이 지문 표시나 화자 표시가 아니면 소설식으로 보고 지문으로 둔다.
  const first = paragraphs.flat().find((p) => p.kind !== "inline" || inlineText([p.node]).trim());
  const undecided = steady && !marked && first?.kind === "inline" && !isNarrationNode(first.node);
  const mode: Mode = hasDialogue || undecided ? "narration" : "dialogue";

  const out: ChatSegment[] = [];
  const line = roster ? new SpeakerLine() : null;
  parts.forEach((blocks, i) => {
    if (i > 0) out.push({ type: "slot" });
    for (const block of blocks) {
      if (isProse(block)) {
        segmentParagraph(pieces(block.children), mode, !!opts.streaming, out, line, opts.source);
        line?.newline();
      } else {
        line?.interrupt();
        out.push({ type: "block", block: line ? namedBlock(block, opts.blockSpeaker) : block });
      }
    }
    line?.newline();
  });
  return out;
}

/**
 * 화자 표시가 지금 어느 대사에 적용되는지 (parseSpeakerMarkers와 같은 줄 규칙).
 * current: 지금 줄에 적용 중인 화자. 표시 뒤에 글이 오지 않은 채 줄이 끝나면(표시만 있는 줄·줄 끝 표시) 다음 줄로 넘긴다.
 */
class SpeakerLine {
  current: string | undefined;
  private spoke = false;
  mark(name: string) {
    this.current = name;
    this.spoke = false;
  }
  content() {
    this.spoke = true;
  }
  newline() {
    if (this.spoke) this.current = undefined;
  }
  /** 표·목록·코드 같은 블록이 끼면 넘기던 화자를 버린다 */
  interrupt() {
    this.current = undefined;
    this.spoke = false;
  }
}

type ProseBlock = Extract<MdBlock, { type: "paragraph" }>;

/** 지문·대사로 나눌 문단인지. 목록 문단은 마크다운 블록으로 그대로 둔다. */
function isProse(block: MdBlock): block is ProseBlock {
  if (block.type !== "paragraph") return false;
  const lines = inlineText(block.children)
    .split("\n")
    .filter((l) => l.trim());
  return !(lines.length > 0 && lines.every((l) => LIST_LINE_RE.test(l)));
}

type Piece = { kind: "dialogue"; node: MdInline } | { kind: "image"; image: MdImage } | { kind: "inline"; node: MdInline };

/**
 * 문단 인라인 → 조각 재료. 대사라도 문장 속에 박힌 인용("안녕"이라고, 『데미안』을)은 말풍선으로 떼지 않고 앞뒤 글에 남긴다.
 */
function pieces(children: MdInline[]): Piece[] {
  return children.map((node, i): Piece => {
    if (node.type === "image") return { kind: "image", image: node };
    if (dialogueOf(node) && !embedded(children[i - 1], children[i + 1])) return { kind: "dialogue", node };
    return { kind: "inline", node };
  });
}

/** 대사 노드 (**"굵은 대사"** 처럼 굵게로 감싼 대사도) */
function dialogueOf(node: MdInline): Extract<MdInline, { children: MdInline[] }> | null {
  if (node.type === "dialogue") return node;
  if (node.type === "strong" && node.children.length === 1) return dialogueOf(node.children[0]);
  return null;
}

/** 앞 글이 글자로 끝나거나 뒤 글이 글자로 시작하면 문장 속 인용이다. */
function embedded(prev?: MdInline, next?: MdInline) {
  const before = prev?.type === "text" ? prev.text.slice(-1) : "";
  const after = next?.type === "text" ? next.text.slice(0, 1) : "";
  return WORD_EDGE_RE.test(before) || WORD_EDGE_RE.test(after);
}

function isNarrationNode(node: MdInline): boolean {
  return node.type === "narration" || (node.type === "strong" && node.children.length === 1 && isNarrationNode(node.children[0]));
}

function segmentParagraph(ps: Piece[], mode: Mode, streaming: boolean, out: ChatSegment[], line: SpeakerLine | null, source: SegmentOptions["source"]) {
  // 묶음은 readText가 같은 배열에 이어 붙이므로 새 배열로 바꾸지 않고 비운다 (pushRun은 노드만 옮겨 담는다).
  const run: MdInline[] = [];
  /**
   * 채팅식 답변에서 지금 묶음(표시 없는 글 → 대사 말풍선)의 화자. 앞 문단이 표시만 남기고 끝났으면(`@민재@` 뒤 빈 줄)
   * 그 화자로 시작한다. 이 문단 첫 글 앞에는 follow()가 불리지 않아 여기서 이어받지 않으면 본인 대사로 그려진다.
   */
  // 같은 장면에 따옴표 대사와 @이름@만 쓴 대사가 섞여도 표시를 잃지 않는다.
  let runSpeaker = line?.current;
  const flush = (nextMarker = false) => {
    const runMode = source && runSpeaker ? "dialogue" : source === "situation" ? "narration" : mode;
    const spoke = pushRun(run, runMode, out, runSpeaker, source === "assistant");
    // 따옴표 없는 첫 대사도 표시 하나를 소비한다. 방금 읽은 다음 표시는 보존한다.
    if (source === "assistant" && spoke && !nextMarker) {
      line?.interrupt();
      runSpeaker = undefined;
    }
    run.length = 0;
  };
  // 채팅식 답변은 화자가 바뀌는 자리에서 묶음을 끊는다 (소설식은 대사가 따로 조각이라 끊을 필요가 없다).
  const follow = (marked = false) => {
    if (!line || (!source && mode !== "dialogue") || (line.current === runSpeaker && !(marked && source === "assistant"))) return;
    flush(marked);
    runSpeaker = line.current;
  };
  for (const p of ps) {
    if (p.kind === "inline") {
      if (!line) run.push(p.node);
      else if (p.node.type === "text") readText(p.node.text, run, line, follow);
      else {
        const node = withoutMarks(p.node);
        const text = inlineText([node]);
        if (text.trim()) line.content();
        run.push(node);
        if (text.includes("\n")) {
          line.newline();
          follow();
        }
      }
    } else if (p.kind === "image") {
      flush();
      out.push({ type: "image", image: p.image });
    } else {
      const segment = dialogueSegment(p.node, streaming);
      if (segment === "drop") continue;
      if (!segment) {
        run.push(line ? withoutMarks(p.node) : p.node);
        line?.content();
        continue;
      }
      flush();
      if (!line) {
        out.push(segment);
        continue;
      }
      const inner = leadingMark(segment);
      const speaker = inner?.speaker ?? line.current;
      out.push({ ...segment, children: inner?.children ?? segment.children.map(withoutMarks), ...(speaker ? { speaker } : {}) });
      line.content();
      // 따옴표 뒤에 이어지는 일반 문장은 지문으로 남긴다.
      runSpeaker = undefined;
      if (source === "assistant") line.interrupt();
    }
  }
  flush();
}

/** 문단의 글 노드를 화자 표시·줄바꿈 단위로 읽어 묶음에 붙인다. 표시 글자는 붙이지 않는다 */
function readText(text: string, run: MdInline[], line: SpeakerLine, follow: (marked?: boolean) => void) {
  for (const token of splitSpeakerMarks(text)) {
    if (typeof token !== "string") {
      line.mark(token.speaker);
      follow(true);
      continue;
    }
    token.split("\n").forEach((part, i) => {
      if (i > 0) {
        appendText(run, "\n");
        line.newline();
        follow();
      }
      if (!part) return;
      if (part.trim()) line.content();
      appendText(run, part);
    });
  }
}

/** 이어진 글은 한 노드로 붙인다 (표시가 없으면 파서가 만든 노드와 같은 모양이 된다) */
function appendText(run: MdInline[], text: string) {
  const last = run.at(-1);
  if (last?.type === "text") run[run.length - 1] = { type: "text", text: last.text + text };
  else run.push({ type: "text", text });
}

/** 따옴표 바로 안쪽의 화자 표시("@민재@ 어디 가?")를 읽는다. 없으면 null */
function leadingMark(segment: DialogueSegment): { speaker: string; children: MdInline[] } | null {
  const first = segment.children[0];
  if (!segment.quoted || first?.type !== "text") return null;
  const [head, ...rest] = splitSpeakerMarks(first.text.slice(1));
  if (!head || typeof head === "string") return null;
  const text = first.text[0] + rest.filter((t) => typeof t === "string").join("");
  return { speaker: head.speaker, children: [{ type: "text", text }, ...segment.children.slice(1).map(withoutMarks)] };
}

/** 노드 안 글에서 화자 표시를 지운다 (지문·굵게 속 표시는 화자로 읽지 않는다) */
function withoutMarks(node: MdInline): MdInline {
  if (node.type === "text") {
    const tokens = splitSpeakerMarks(node.text);
    return tokens.length === 1 && typeof tokens[0] === "string" ? node : { type: "text", text: tokens.filter((t) => typeof t === "string").join("") };
  }
  if (node.type === "strong" || node.type === "narration" || node.type === "dialogue") return { ...node, children: node.children.map(withoutMarks) };
  return node;
}

/**
 * 표·목록·인용·제목 안의 화자 표시는 `이름: ` 으로 바꾼다 (말풍선으로 나누지 않는 블록이라 누가 한 말인지 글로 남긴다).
 * 파서가 대사를 따로 노드로 떼므로 줄 단위가 아니라 표시 자리마다 바꾼다.
 */
function namedBlock(block: MdBlock, label?: SegmentOptions["blockSpeaker"]): MdBlock {
  const named = (text: string) =>
    splitSpeakerMarks(text)
      .map((t) => (typeof t === "string" ? t : `${label?.(t.speaker) ?? t.speaker}: `))
      .join("");
  const inline = (nodes: MdInline[]): MdInline[] =>
    nodes.map((n) =>
      n.type === "text"
        ? { ...n, text: named(n.text) }
        : n.type === "strong" || n.type === "narration" || n.type === "dialogue"
          ? { ...n, children: inline(n.children) }
          : n,
    );
  switch (block.type) {
    case "paragraph":
    case "heading":
      return { ...block, children: inline(block.children) };
    case "quote":
      return { ...block, children: block.children.map(child => namedBlock(child, label)) };
    case "list":
      return { ...block, items: block.items.map(inline) };
    case "table":
      return { ...block, head: block.head.map(inline), rows: block.rows.map((row) => row.map(inline)) };
    default:
      return block;
  }
}

/**
 * 대사 노드 → 대사 조각. 따옴표 안이 비었으면 글로 두고(null), 스트리밍 중 막 연 따옴표만 아직 그리지 않는다("drop").
 */
function dialogueSegment(node: MdInline, streaming: boolean): DialogueSegment | null | "drop" {
  const dialogue = dialogueOf(node)!;
  const plain = node.type === "dialogue";
  const text = inlineText(dialogue.children);
  const openChar = text[0];
  const closeChar = DIALOGUE_QUOTES[openChar];
  const open = !(text.length >= 2 && text.endsWith(closeChar));
  const inner = text.slice(1, open ? undefined : -1);
  if (!inner.trim()) return open && streaming ? "drop" : null;
  return { type: "dialogue", children: plain ? dialogue.children : [node], quoted: plain, open };
}

/**
 * 대사 사이 글 묶음을 조각으로. 소설식(따옴표 대사가 있는 답변)이면 통째로 지문,
 * 채팅식(따옴표 없이 *지문*만 있는 답변)이면 *지문* 은 지문, 표시 없는 글은 대사 말풍선이 된다.
 */
function pushRun(run: MdInline[], mode: Mode, out: ChatSegment[], speaker?: string, single = false) {
  if (mode === "narration") {
    const children = trimInlines(run);
    if (children.length) out.push({ type: "narration", children });
    return;
  }
  // 공백뿐인 글은 앞 묶음에 붙여 *지문* *지문* 사이 띄어쓰기가 빈 말풍선이 되지 않게 한다.
  const groups: { narration: boolean; nodes: MdInline[] }[] = [];
  for (const node of run) {
    const blank = node.type === "text" && !node.text.trim();
    const narration = blank ? (groups.at(-1)?.narration ?? true) : isNarrationNode(node);
    const last = groups.at(-1);
    if (last && last.narration === narration) last.nodes.push(node);
    else groups.push({ narration, nodes: [node] });
  }
  let spoke = false;
  for (const g of groups) {
    const children = trimInlines(g.nodes);
    if (!children.length) continue;
    out.push(
      g.narration ? { type: "narration", children } : { type: "dialogue", children, quoted: false, open: false, ...(speaker ? { speaker } : {}) },
    );
    if (!g.narration) {
      spoke = true;
      if (single) speaker = undefined;
    }
  }
  return spoke;
}

/** 앞뒤 공백 글을 다듬은 새 배열 (파서 노드는 건드리지 않는다). 글자가 하나도 없으면 빈 배열 */
function trimInlines(nodes: MdInline[]): MdInline[] {
  const out = nodes.map((n) => (n.type === "text" ? { ...n } : n));
  while (out.length && out[0].type === "text") {
    const first = out[0] as { type: "text"; text: string };
    first.text = first.text.trimStart();
    if (first.text) break;
    out.shift();
  }
  while (out.length && out[out.length - 1].type === "text") {
    const last = out[out.length - 1] as { type: "text"; text: string };
    last.text = last.text.trimEnd();
    if (last.text) break;
    out.pop();
  }
  return out;
}

/** 말풍선에 그릴 글: 따옴표 대사면 여는 따옴표와 (닫혔으면) 닫는 따옴표를 뗀다. 말풍선이 대사임을 보여 주므로 따옴표는 겹친다. */
export function bubbleInlines(segment: DialogueSegment): MdInline[] {
  if (!segment.quoted) return segment.children;
  const out = segment.children.map((n) => (n.type === "text" ? { ...n } : n));
  const first = out[0];
  if (first?.type === "text") first.text = first.text.slice(1);
  const last = out[out.length - 1];
  if (!segment.open && last?.type === "text") last.text = last.text.slice(0, -1);
  return trimInlines(out);
}

/** 연달아 나온 같은 화자의 대사를 한 묶음으로 (얼굴·이름은 묶음마다 한 번). speakerKey로 같은 인물인지 가린다. */
export type SegmentRun = { type: "dialogue"; speaker?: string; lines: DialogueSegment[] } | Exclude<ChatSegment, DialogueSegment>;

export function groupSegments(segments: readonly ChatSegment[], speakerKey: (speaker?: string) => string = (s) => s ?? ""): SegmentRun[] {
  const out: SegmentRun[] = [];
  for (const segment of segments) {
    if (segment.type !== "dialogue") {
      out.push(segment);
      continue;
    }
    const last = out.at(-1);
    if (last?.type === "dialogue" && speakerKey(last.speaker) === speakerKey(segment.speaker)) last.lines.push(segment);
    else out.push({ type: "dialogue", speaker: segment.speaker, lines: [segment] });
  }
  return out;
}

/** 인라인 노드의 보이는 글 (이미지는 빈 글) */
export function inlineText(nodes: readonly MdInline[]): string {
  return nodes.map((n) => (n.type === "text" || n.type === "code" ? n.text : n.type === "image" ? "" : inlineText(n.children))).join("");
}
