import { inlineText, type BlockSegment, type ChatSegment, type ImageSegment, type SlotSegment } from "@/lib/chat-segments";
import type { MdInline } from "@/lib/chat-markdown";
import { splitStatusLines } from "@/lib/chat-status-line";

/*
 * 대화 화면에서 줄글과 말풍선을 가르는 규칙 (서버·클라이언트 공용, 순수 함수)
 *
 *   말풍선 = 한 인물의 대사와 그 대사에 붙은 짧은 몸짓. 얼굴과 이름은 말풍선 위에 한 번만 둔다.
 *   줄글   = 장면을 서술하는 긴 지문, 대사가 없는 지문.
 *
 *   *펜을 내려놓고 턱을 괸다.* "왜 멈추지?"        →  말풍선(몸짓, 대사)
 *   *(BEAT_MAX자를 넘는 서술)* "왔네."            →  줄글, 말풍선(대사)
 *   "가자." *민재가 끼어든다.* @민재@ "나도."      →  말풍선(대사), 민재 말풍선(몸짓, 대사)
 *
 * 짧은 지문은 뒤따르는 대사의 말풍선에 넣고, 뒤에 대사가 없으면 바로 앞 말풍선 끝에 붙인다.
 * 상태 줄·표·코드·이미지는 말풍선을 끊고 읽는 순서대로 따로 둔다. 글자를 빼거나 옮기지 않는다.
 *
 * 받는 중(streaming)에는 끝에 있는 짧은 지문이 어느 자리로 갈지 아직 모른다. 줄글로 먼저 그리면 대사가 붙는 순간
 * 말풍선 안으로 옮겨져 글이 튀므로, 자리가 정해질 때(대사가 이어짐, BEAT_MAX를 넘음, 답변이 끝남)까지 그리지 않는다.
 */

/** 말풍선 안에 넣는 지문의 최대 글자 수 (휴대폰에서 네 줄 안쪽) */
export const BEAT_MAX = 90;

export type StoryPart = { type: "beat" | "line"; children: MdInline[] };
export type StoryPiece =
  | { type: "bubble"; speaker?: string; parts: StoryPart[] }
  | { type: "prose"; children: MdInline[] }
  | { type: "status"; lines: string[][] }
  | BlockSegment
  | ImageSegment
  | SlotSegment;

/** speakerKey로 같은 인물인지 가린다 (별명으로 불러도 같은 말풍선에 잇는다). streaming이면 자리가 정해진 조각만 돌려준다 */
export function storyPieces(segments: readonly ChatSegment[], speakerKey: (speaker?: string) => string = s => s ?? "", streaming = false): StoryPiece[] {
  const out: StoryPiece[] = [];
  /** 아직 어느 말풍선에 붙을지 모르는 짧은 지문 */
  let beats: StoryPart[] = [];
  const lastBubble = () => {
    const last = out.at(-1);
    return last?.type === "bubble" ? last : null;
  };
  const settle = () => {
    const bubble = lastBubble();
    if (bubble) bubble.parts.push(...beats);
    else out.push(...beats.map(({ children }) => ({ type: "prose" as const, children })));
    beats = [];
  };

  for (const segment of segments) {
    if (segment.type === "narration" || (segment.type === "dialogue" && !segment.quoted)) {
      const spoken = segment.type === "dialogue";
      for (const piece of splitStatusLines(segment.children)) {
        if (piece.type === "status") {
          settle();
          out.push(piece);
        } else if (spoken) say(segment.speaker, piece.children);
        else if ([...inlineText(piece.children)].length > BEAT_MAX) {
          settle();
          out.push({ type: "prose", children: piece.children });
        } else beats.push({ type: "beat", children: piece.children });
      }
    } else if (segment.type === "dialogue") say(segment.speaker, segment.children);
    else {
      settle();
      out.push(segment);
    }
  }
  if (!streaming) settle();
  return out;

  function say(speaker: string | undefined, children: MdInline[]) {
    const line: StoryPart = { type: "line", children };
    const bubble = lastBubble();
    if (bubble && speakerKey(bubble.speaker) === speakerKey(speaker)) bubble.parts.push(...beats, line);
    else out.push({ type: "bubble", speaker, parts: [...beats, line] });
    beats = [];
  }
}

/** 접었을 때 보일 첫 문단의 글. 화면은 네 줄까지만 보인다 */
export function firstParagraph(segments: readonly ChatSegment[]) {
  const first = segments.find(s => s.type === "narration" || s.type === "dialogue");
  const text = first ? inlineText(first.children).trim() : "";
  const [paragraph = ""] = text.split(/\n\s*\n/, 1);
  return { text: paragraph.trim(), more: segments.length > 1 || paragraph.length < text.length };
}
