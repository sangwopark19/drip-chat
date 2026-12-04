import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CharacterImage } from "@/db/schema";
import { imageAssets, MULTI_IMAGE_MAX, parseMarkdown, plainText, type BodyImages, type MdBlock, type MdInline } from "./chat-markdown";
import {
  bubbleInlines,
  groupSegments,
  inlineText,
  segmentReply,
  type ChatSegment,
  type DialogueSegment,
  type SegmentOptions,
  type SpeakerReader,
} from "./chat-segments";

const IMAGES: CharacterImage[] = [
  { id: "cover", url: "/seed/c/cover.webp", emotion: "표지" },
  { id: "smile", url: "/files/u/1/smile.webp", emotion: "웃음", code: "smile" },
];
const images = (max = MULTI_IMAGE_MAX): BodyImages => ({ assets: imageAssets(IMAGES), allowedPrefixes: ["/files/", "/seed/"], max });

/** 조각을 읽기 쉬운 한 줄로: N:지문 / D:대사 / B:블록 종류 / I:이미지 / S(장면 자리) */
function show(segments: ChatSegment[] | null) {
  if (!segments) return null;
  return segments.map((s) => {
    switch (s.type) {
      case "narration":
        return `N:${inlineText(s.children)}`;
      case "dialogue":
        return `D${s.open ? "…" : ""}${s.quoted ? "" : "~"}${s.speaker ? `@${s.speaker}` : ""}:${inlineText(s.children)}`;
      case "block":
        return `B:${s.block.type}`;
      case "image":
        return `I:${s.image.assetId ?? s.image.src}`;
      case "slot":
        return "S";
    }
  });
}

const seg = (text: string, opts?: SegmentOptions) => show(segmentReply(text, opts));

function blockText(b: MdBlock): string {
  switch (b.type) {
    case "paragraph":
    case "heading":
      return inlineText(b.children);
    case "quote":
      return b.children.map(blockText).join("");
    case "code":
      return b.text;
    case "table":
      return [b.head, ...b.rows].map((row) => row.map(inlineText).join("")).join("");
    case "hr":
      return "";
  }
}

/** 조각을 이어 붙인 보이는 글 */
function segmentsText(segments: ChatSegment[]) {
  return segments
    .map((s) => (s.type === "narration" || s.type === "dialogue" ? inlineText(s.children) : s.type === "block" ? blockText(s.block) : ""))
    .join("");
}

const noSpace = (s: string) => s.replace(/\s+/g, "");

describe("지문·대사 나누기", () => {
  test("한 문단 안에 섞인 지문과 대사를 읽는 순서대로 나눈다", () => {
    assert.deepEqual(seg('*고개를 든다.* "왔네?" *손을 흔든다.*'), ["N:고개를 든다.", 'D:"왔네?"', "N:손을 흔든다."]);
  });

  test("줄마다 이어지는 대사는 대사 조각 여러 개, 같은 화자라 한 묶음", () => {
    const segments = segmentReply('*그가 웃었다.*\n"안녕."\n"오랜만이야."')!;
    assert.deepEqual(show(segments), ["N:그가 웃었다.", 'D:"안녕."', 'D:"오랜만이야."']);
    const runs = groupSegments(segments);
    assert.deepEqual(
      runs.map((r) => (r.type === "dialogue" ? `G${r.lines.length}` : r.type)),
      ["narration", "G2"],
    );
  });

  test("지문이 끼면 대사 묶음이 나뉜다", () => {
    const runs = groupSegments(segmentReply('"안녕." *웃는다.* "잘 지냈어?"')!);
    assert.deepEqual(
      runs.map((r) => (r.type === "dialogue" ? `G${r.lines.length}` : r.type)),
      ["G1", "narration", "G1"],
    );
  });

  test("따옴표 모양: \"…\" “…” 「…」 『…』", () => {
    assert.deepEqual(seg('*끄덕인다.* “좋아.” 「정말?」 『그래.』'), ["N:끄덕인다.", "D:“좋아.”", "D:「정말?」", "D:『그래.』"]);
  });

  test("대사 안의 *지문* 은 말풍선 안에 남는다", () => {
    const segments = segmentReply('*돌아본다.* "정말 *웃으며* 싫어"')!;
    assert.deepEqual(show(segments), ["N:돌아본다.", 'D:"정말 웃으며 싫어"']);
    const dialogue = segments[1] as DialogueSegment;
    assert.ok(dialogue.children.some((n) => n.type === "narration"));
  });

  test("지문 안 따옴표는 지문으로 둔다", () => {
    assert.deepEqual(seg('*그가 "안녕"이라 말했다*'), ['N:그가 "안녕"이라 말했다']);
  });

  test("문장 속 인용(\"…\"이라고, 『…』을)은 떼지 않는다", () => {
    assert.deepEqual(seg('그가 "안녕"이라고 말했다. "잘 가."'), ['N:그가 "안녕"이라고 말했다.', 'D:"잘 가."']);
    assert.equal(seg("그는 『데미안』을 읽었다."), null);
  });

  test("소설식: 따옴표 대사가 있으면 표시 없는 문단은 지문", () => {
    assert.deepEqual(seg('그는 창밖을 보았다.\n\n"왔어?" 그가 물었다.'), ["N:그는 창밖을 보았다.", 'D:"왔어?"', "N:그가 물었다."]);
  });

  test("채팅식: 따옴표 없이 *지문*만 있으면 표시 없는 글이 대사", () => {
    assert.deepEqual(seg("*웃는다.* 안녕? *손을 흔든다.*\n오늘 뭐 해?"), ["N:웃는다.", "D~:안녕?", "N:손을 흔든다.", "D~:오늘 뭐 해?"]);
    assert.deepEqual(seg("*고개를 든다.* *웃는다.*"), ["N:고개를 든다. 웃는다."]);
  });

  test("굵은 대사·굵은 지문", () => {
    assert.deepEqual(seg('***쾅!*** **"멈춰!"**'), ["N:쾅!", 'D~:"멈춰!"']);
  });

  test("빈 따옴표는 글로 둔다", () => {
    assert.deepEqual(seg('*웃는다.* "" "응"'), ['N:웃는다. ""', 'D:"응"']);
  });
});

describe("블록·이미지는 그대로", () => {
  test("표·코드 블록은 파서 블록 그대로 따로 둔다", () => {
    const body = '*상태창을 연다.*\n\n| 이름 | 호감도 |\n|---|:-:|\n| 서준 | "50" |\n\n```\n*별표* "따옴표"\n```\n\n"됐지?"';
    const segments = segmentReply(body)!;
    assert.deepEqual(show(segments), ["N:상태창을 연다.", "B:table", "B:code", 'D:"됐지?"']);
    const blocks = parseMarkdown(body);
    assert.deepEqual((segments[1] as Extract<ChatSegment, { type: "block" }>).block, blocks[1]);
    assert.deepEqual((segments[2] as Extract<ChatSegment, { type: "block" }>).block, blocks[2]);
  });

  test("목록·제목·인용·구분선도 블록", () => {
    assert.deepEqual(seg('# 1화\n\n- 호감도 50\n- 장소 옥상\n\n> "메모"\n\n---\n\n*웃는다.* "가자."'), [
      "B:heading",
      "B:paragraph",
      "B:quote",
      "B:hr",
      "N:웃는다.",
      'D:"가자."',
    ]);
  });

  test("이미지 코드는 읽는 순서대로 이미지 조각", () => {
    assert.deepEqual(seg('*웃는다.*\nimg:smile\n"안녕"', { images: images() }), ["N:웃는다.", "I:smile", 'D:"안녕"']);
  });

  test("멀티 이미지 장수 제한은 답변 전체로 센다", () => {
    assert.deepEqual(seg('img:smile\n*웃는다.*\nimg:smile\n"안녕"', { images: images(1) }), ["I:smile", "N:웃는다.", 'D:"안녕"']);
  });

  test("장면 이미지 자리(slotAt)는 그 위치에 slot 조각", () => {
    const body = '*문을 연다.*\n"들어와."';
    assert.deepEqual(seg(body, { slotAt: body.indexOf('"') }), ["N:문을 연다.", "S", 'D:"들어와."']);
  });
});

describe("표시 없는 답변은 말풍선 하나", () => {
  test("지문·대사 표시가 없으면 null", () => {
    assert.equal(seg("안녕? 오늘은 뭐 했어?"), null);
    assert.equal(seg("| a | b |\n|---|---|\n| 1 | 2 |"), null);
    assert.equal(seg(""), null);
  });
});

describe("스트리밍 중 덜 온 글", () => {
  test("닫히지 않은 지문·대사는 지금 모양대로", () => {
    assert.deepEqual(seg("*고개를"), ["N:고개를"]);
    assert.deepEqual(seg('*고개를 든다.* "안', { streaming: true }), ["N:고개를 든다.", 'D…:"안']);
  });

  test("막 연 빈 따옴표는 스트리밍 중에만 아직 그리지 않는다", () => {
    assert.deepEqual(seg('*고개를 든다.* "', { streaming: true }), ["N:고개를 든다."]);
    assert.deepEqual(seg('*고개를 든다.* "'), ['N:고개를 든다. "']);
  });

  test("글이 더 오면 같은 앞 조각을 유지한 채 뒤에 붙는다", () => {
    const full = '*고개를 든다.* "왔네?" *웃는다.*';
    for (let n = 1; n <= full.length; n++) {
      const segments = segmentReply(full.slice(0, n), { streaming: true });
      if (!segments) continue;
      const shown = show(segments)!;
      const final = show(segmentReply(full))!;
      // 마지막 조각만 자라는 중이고 그 앞 조각은 다 쓴 답변과 같다.
      assert.deepEqual(shown.slice(0, -1), final.slice(0, shown.length - 1), full.slice(0, n));
    }
  });
});

describe("글자 보존", () => {
  const bodies = [
    '*고개를 든다.* "왔네?" *손을 흔든다.*',
    '그가 "안녕"이라고 말했다. "잘 가."\n\n그는 문을 닫았다.',
    "*웃는다.* 안녕? *손을 흔든다.*\n오늘 뭐 해?",
    '*상태창.*\n\n| 이름 | 호감도 |\n|---|---|\n| 서준 | 50 |\n\n```\ncode "x"\n```\n\n"됐지?"',
    '# 제목\n\n- 하나\n- 둘\n\n> 인용 "a"\n\n「좋아」 *끄덕인다* 『그래』 “응” **"멈춰"** ***쾅***',
    '*웃는다.*\nimg:smile 본문 뒤 글\n"안녕 `코드` **굵게**"',
  ];
  for (const body of bodies) {
    test(`조각을 이어 붙이면 보이는 글과 같다: ${body.slice(0, 20)}`, () => {
      const opts = { images: images() };
      const segments = segmentReply(body, opts);
      assert.ok(segments);
      assert.equal(noSpace(segmentsText(segments)), noSpace(plainText(body, opts.images)));
    });
  }
});

describe("말풍선 글", () => {
  test("따옴표 대사는 따옴표를 떼고, 원본 조각은 바꾸지 않는다", () => {
    const [, d] = segmentReply('*웃는다.* "안녕 *웃음* 반가워"')! as [ChatSegment, DialogueSegment];
    assert.equal(inlineText(bubbleInlines(d)), "안녕 웃음 반가워");
    assert.equal(inlineText(d.children), '"안녕 웃음 반가워"');
  });

  test("닫히지 않은 대사는 여는 따옴표만 뗀다", () => {
    const d: DialogueSegment = { type: "dialogue", children: [{ type: "text", text: "「안녕" }], quoted: true, open: true };
    assert.equal(inlineText(bubbleInlines(d)), "안녕");
  });

  test("표시 없는 대사는 그대로", () => {
    const children: MdInline[] = [{ type: "text", text: '"그냥 글' }];
    assert.equal(bubbleInlines({ type: "dialogue", children, quoted: false, open: false }), children);
  });
});

describe("화자 연결 지점", () => {
  /** 예: 앞 지문 끝의 `이름:` 을 화자로 읽는다 (인물 카드 PR이 넣을 읽기의 모양 확인용) */
  const colonReader: SpeakerReader = ({ before }) => {
    const last = before.at(-1);
    const m = last?.type === "text" ? /([\p{L}]+):\s*$/u.exec(last.text) : null;
    if (!m || last?.type !== "text") return null;
    return { speaker: m[1], before: [...before.slice(0, -1), { type: "text", text: last.text.slice(0, m.index) }] };
  };

  test("기본은 화자 없음 (모든 대사가 주인공)", () => {
    assert.deepEqual(seg('서준: "안녕"'), ['N:서준:', 'D:"안녕"']);
  });

  test("readSpeaker가 화자를 읽으면 대사에 speaker, 표시는 지문에서 뗀다", () => {
    assert.deepEqual(seg('*문이 열린다.*\n서준: "안녕"\n"어서 와"\n민호: "왔어?"', { readSpeaker: colonReader }), [
      "N:문이 열린다.",
      'D@서준:"안녕"',
      'D:"어서 와"',
      'D@민호:"왔어?"',
    ]);
  });

  test("화자가 다르면 묶음을 나누고, speakerKey로 같은 인물로 볼 수 있다", () => {
    const segments = segmentReply('서준: "안녕"\n민호: "왔어?"', { readSpeaker: colonReader })!;
    assert.deepEqual(
      groupSegments(segments).map((r) => (r.type === "dialogue" ? `${r.speaker}:${r.lines.length}` : r.type)),
      ["서준:1", "민호:1"],
    );
    assert.deepEqual(
      groupSegments(segments, () => "").map((r) => (r.type === "dialogue" ? r.lines.length : r.type)),
      [2],
    );
  });
});
