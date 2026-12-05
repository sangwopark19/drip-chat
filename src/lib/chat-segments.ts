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
 */

export type NarrationSegment = { type: "narration"; children: MdInline[] };

export type DialogueSegment = {
  type: "dialogue";
  /** 말풍선 글. 따옴표 대사면 여는·닫는 따옴표 글자를 포함한다 (화면은 bubbleInlines로 뗀다) */
  children: MdInline[];
  /** 말하는 인물 이름. 없으면 주인공(이 대화방의 캐릭터). 화자 표시를 읽는 자리는 SegmentOptions.readSpeaker */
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

/**
 * 화자 표시 읽기. 대사 조각과 바로 앞 지문 조각(없으면 빈 배열)을 받아, 화자를 찾으면 이름과 표시를 뗀 글을 돌려준다.
 * before를 빈 배열로 돌려주면 앞 지문 조각을 지운다. 돌려주지 않은 쪽은 그대로 둔다.
 */
export type SpeakerReader = (input: { before: MdInline[]; dialogue: MdInline[] }) => {
  speaker: string;
  before?: MdInline[];
  dialogue?: MdInline[];
} | null;

export type SegmentOptions = {
  /** 본문 이미지 설정 (MessageBody와 같음). 없으면 이미지 문법을 글자 그대로 둔다 */
  images?: BodyImages;
  /** 이 위치(본문 글자 인덱스)에 장면 이미지 자리 조각을 넣는다 (MessageBody slot과 같은 규칙) */
  slotAt?: number;
  /**
   * 화자 표시를 읽는 함수. 지금은 아무도 넘기지 않아 모든 대사가 주인공 몫이다.
   * 인물 카드가 대사 앞 화자 표시(예: `서준: "…"`)를 읽게 되면 여기에 읽는 함수를 넘기거나 기본값으로 둔다.
   */
  readSpeaker?: SpeakerReader;
  /** 스트리밍 중이면 본문 끝에 막 연 빈 따옴표를 아직 그리지 않는다 (다음 글자가 오면 말풍선이 된다) */
  streaming?: boolean;
};

/** 목록 줄 (- 항목, + 항목, • 항목, 1. 항목, 1) 항목) */
const LIST_LINE_RE = /^\s*(?:[-+•]|\d{1,3}[.)])\s+\S/;
const WORD_EDGE_RE = /[\p{L}\p{N}]/u;

type Mode = "narration" | "dialogue";

/** 답변 본문 → 채팅 모드 조각. 지문·대사 표시가 하나도 없으면 null (말풍선 하나로 그린다) */
export function segmentReply(body: string, opts: SegmentOptions = {}): ChatSegment[] | null {
  const options = { images: opts.images };
  // 본문을 나눠 읽어도 멀티 이미지 장수 제한은 답변 전체로 센다 (MessageBody와 같음).
  const state: ParseState = { images: 0 };
  const at = opts.slotAt;
  const parts =
    at === undefined
      ? [parseMarkdown(body, options, state)]
      : [parseMarkdown(body.slice(0, at).trimEnd(), options, state), parseMarkdown(body.slice(at).trimStart(), options, state)];

  const paragraphs = parts.flat().flatMap((b) => (isProse(b) ? [pieces(b.children)] : []));
  const hasDialogue = paragraphs.some((ps) => ps.some((p) => p.kind === "dialogue"));
  const hasNarration = paragraphs.some((ps) => ps.some((p) => p.kind === "inline" && isNarrationNode(p.node)));
  if (!hasDialogue && !hasNarration) return null;
  const mode: Mode = hasDialogue ? "narration" : "dialogue";

  const out: ChatSegment[] = [];
  parts.forEach((blocks, i) => {
    if (i > 0) out.push({ type: "slot" });
    for (const block of blocks) {
      if (isProse(block)) segmentParagraph(pieces(block.children), mode, !!opts.streaming, out);
      else out.push({ type: "block", block });
    }
  });
  return opts.readSpeaker ? applySpeakers(out, opts.readSpeaker) : out;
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

function segmentParagraph(ps: Piece[], mode: Mode, streaming: boolean, out: ChatSegment[]) {
  let run: MdInline[] = [];
  const flush = () => {
    pushRun(run, mode, out);
    run = [];
  };
  for (const p of ps) {
    if (p.kind === "inline") {
      run.push(p.node);
    } else if (p.kind === "image") {
      flush();
      out.push({ type: "image", image: p.image });
    } else {
      const segment = dialogueSegment(p.node, streaming);
      if (segment === "drop") continue;
      if (!segment) {
        run.push(p.node);
        continue;
      }
      flush();
      out.push(segment);
    }
  }
  flush();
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
function pushRun(run: MdInline[], mode: Mode, out: ChatSegment[]) {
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
  for (const g of groups) {
    const children = trimInlines(g.nodes);
    if (!children.length) continue;
    out.push(g.narration ? { type: "narration", children } : { type: "dialogue", children, quoted: false, open: false });
  }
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

/** 대사마다 화자 읽기를 돌린다. 화자 표시가 든 앞 지문은 읽은 뒤 남은 글로 바꾸고, 비면 지운다. */
function applySpeakers(segments: ChatSegment[], read: SpeakerReader): ChatSegment[] {
  const out: ChatSegment[] = [];
  for (const segment of segments) {
    if (segment.type !== "dialogue") {
      out.push(segment);
      continue;
    }
    const prev = out.at(-1);
    const before = prev?.type === "narration" ? prev.children : [];
    const found = read({ before, dialogue: segment.children });
    if (!found) {
      out.push(segment);
      continue;
    }
    if (prev?.type === "narration" && found.before) {
      const rest = trimInlines(found.before);
      if (rest.length) out[out.length - 1] = { type: "narration", children: rest };
      else out.pop();
    }
    out.push({ ...segment, speaker: found.speaker, children: found.dialogue ?? segment.children });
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
