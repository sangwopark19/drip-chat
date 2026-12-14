import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CharacterImage } from "@/db/schema";
import { chatRoster, speakerResolver, speakerRoster, stripSpeakerMarkers } from "@/lib/cast-format";
import { imageAssets, MULTI_IMAGE_MAX, parseMarkdown, plainText, type BodyImages, type MdBlock, type MdInline } from "./chat-markdown";
import {
  bubbleInlines,
  groupSegments,
  inlineText,
  segmentReply,
  type ChatSegment,
  type DialogueSegment,
  type SegmentOptions,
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
    case "list":
      return b.items.map(inlineText).join("");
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

describe("화자 표시 (@이름@, 인물 카드가 있는 작품)", () => {
  // 작품의 화자 명단: 인물 카드(이름·별명)와 캐릭터 본인
  const ROSTER = speakerRoster(
    [{ name: "민재", aliases: ["재"] }, { name: "서윤" }, { name: "한별" }, { name: "서준" }, { name: "윤" }, { name: "윤서" }, { name: "Kai Park" }],
    "도재윤",
  );
  const sp = (text: string, opts: SegmentOptions = {}) => seg(text, { ...opts, speakers: ROSTER });

  test("기본은 화자를 읽지 않는다 (인물 카드 없는 작품)", () => {
    assert.deepEqual(seg('@민재@ "안녕"'), ["N:@민재@", 'D:"안녕"']);
  });

  test("대사 바로 앞(같은 줄)의 표시를 그 대사의 화자로 읽고 표시는 그리지 않는다", () => {
    assert.deepEqual(sp('*문이 열린다.* @민재@ "어디 가?"\n@서윤@ "매점."'), ["N:문이 열린다.", 'D@민재:"어디 가?"', 'D@서윤:"매점."']);
    assert.deepEqual(sp('@민재@"붙여 써도"'), ['D@민재:"붙여 써도"']);
  });

  test("지문 뒤 같은 줄에 여러 화자가 이어져도 표시가 지문에 남지 않는다 (검토 실측 입력)", () => {
    assert.deepEqual(sp('*한별이 웃는다.* @한별@ "어서 와!" @서준@ "또 왔네."'), ["N:한별이 웃는다.", 'D@한별:"어서 와!"', 'D@서준:"또 왔네."']);
  });

  test("표시만 있는 줄은 다음 줄(빈 줄 건너뜀)의 대사에 적용한다", () => {
    assert.deepEqual(sp('@민재@\n"어디 가?"'), ['D@민재:"어디 가?"']);
    assert.deepEqual(sp('@민재@\n\n"어디 가?"\n"응?"'), ['D@민재:"어디 가?"', 'D:"응?"']);
    assert.deepEqual(sp('*고개를 든다.* @민재@\n"왔어?"'), ["N:고개를 든다.", 'D@민재:"왔어?"']);
  });

  test("표시는 그 줄 끝까지: 같은 줄의 다음 대사도 같은 화자, 다음 줄은 주인공", () => {
    assert.deepEqual(sp('@민재@ "어디 가?" *가방을 든다.* "같이 가."\n"그래."'), [
      'D@민재:"어디 가?"',
      "N:가방을 든다.",
      'D@민재:"같이 가."',
      'D:"그래."',
    ]);
    assert.deepEqual(sp('"먼저" @서윤@ "나중"'), ['D:"먼저"', 'D@서윤:"나중"']);
  });

  test("표시 뒤 지문이 오고 줄이 바뀌면 다음 줄 대사에는 적용하지 않는다", () => {
    assert.deepEqual(sp('@민재@ *웃는다.*\n"안녕"'), ["N:웃는다.", 'D:"안녕"']);
  });

  test("「」『』“” 대사와 따옴표 안쪽 표시도 읽는다", () => {
    assert.deepEqual(sp("@민재@ 「정말?」 @서윤@ 『그래.』 @Kai@ “OK”"), ["D@민재:「정말?」", "D@서윤:『그래.』", "D@Kai:“OK”"]);
    assert.deepEqual(sp('*웃는다.* "@민재@ 안녕"'), ["N:웃는다.", 'D@민재:"안녕"']);
  });

  test("'윤'과 '윤서'처럼 겹치는 이름도 표시 그대로 나눈다", () => {
    assert.deepEqual(sp('@윤@ "하나" @윤서@ "둘"\n@윤@\n"셋"'), ['D@윤:"하나"', 'D@윤서:"둘"', 'D@윤:"셋"']);
  });

  test("대사로 이어지지 않는 표시는 지우고 지문은 남긴다", () => {
    assert.deepEqual(sp('*@민재@ 웃는다.* "안녕"'), ["N:웃는다.", 'D:"안녕"']);
    // 줄 끝 표시는 다음 줄 전체에 적용한다 (parseSpeakerMarkers와 같다).
    assert.deepEqual(sp('그는 문을 닫았다. @민재@\n\n*바람이 분다.* "춥다."'), ["N:그는 문을 닫았다.", "N:바람이 분다.", 'D@민재:"춥다."']);
    assert.deepEqual(sp('*@민재@ 웃는다.*\n\n*바람이 분다.*'), ["N:웃는다.", "N:바람이 분다."]);
    assert.deepEqual(sp('"끝" @민재@'), ['D:"끝"']);
  });

  test("채팅식 답변(따옴표 없음)은 표시마다 말풍선을 나눈다", () => {
    assert.deepEqual(sp("@민재@ 어디 가? @서윤@ 매점.\n나도 갈래."), ["D~@민재:어디 가?", "D~@서윤:매점.", "D~:나도 갈래."]);
    assert.deepEqual(sp("*웃는다.* @민재@ 안녕?"), ["N:웃는다.", "D~@민재:안녕?"]);
    // 표시만 있는 줄 뒤에 빈 줄을 두고 이어진 대사도 그 화자다 (다음 문단으로 넘긴 화자로 시작한다).
    assert.deepEqual(sp("@민재@\n\n안녕\n나도"), ["D~@민재:안녕", "D~:나도"]);
    assert.deepEqual(sp("@민재@ 어디 가?\n@서윤@\n\n매점."), ["D~@민재:어디 가?", "D~@서윤:매점."]);
  });

  test("지문·대사 표시가 없어도 화자 표시가 있으면 나눈다 (말풍선 하나로 그리면 표시가 보인다)", () => {
    assert.deepEqual(sp("@민재@ 어디 가?"), ["D~@민재:어디 가?"]);
    assert.equal(sp("안녕? 오늘은 뭐 했어?"), null);
  });

  test("표·목록·인용 속 표시는 `이름: ` 으로 바꾸고 코드 블록은 그대로 둔다", () => {
    const segments = segmentReply('- @민재@ "하나"\n- 둘\n\n```\n@민재@ "코드"\n```\n\n@서윤@ "끝"', { speakers: ROSTER })!;
    assert.deepEqual(show(segments), ["B:paragraph", "B:code", 'D@서윤:"끝"']);
    assert.equal(blockText((segments[0] as Extract<ChatSegment, { type: "block" }>).block), '- 민재: "하나"\n- 둘');
    assert.equal(blockText((segments[1] as Extract<ChatSegment, { type: "block" }>).block), '@민재@ "코드"');
  });

  test("스트리밍 중 덜 온 표시(@민)는 글자로 그리지 않는다", () => {
    assert.deepEqual(sp('*웃는다.* "안녕" @', { streaming: true }), ["N:웃는다.", 'D:"안녕"']);
    assert.deepEqual(sp('*웃는다.* "안녕"\n@민', { streaming: true }), ["N:웃는다.", 'D:"안녕"']);
    assert.deepEqual(sp('*웃는다.* "안녕"\n@민재', { streaming: true }), ["N:웃는다.", 'D:"안녕"']);
    assert.deepEqual(sp('*웃는다.* "안녕"\n@민재@', { streaming: true }), ["N:웃는다.", 'D:"안녕"']);
    assert.deepEqual(sp('*웃는다.* "안녕"\n@민재@ "', { streaming: true }), ["N:웃는다.", 'D:"안녕"']);
    assert.deepEqual(sp('*웃는다.* "안녕"\n@민재@ "가', { streaming: true }), ["N:웃는다.", 'D:"안녕"', 'D…@민재:"가']);
    // 다 쓴 답변의 닫히지 않은 @는 표시가 아니라 글이다. 메일 주소는 표시가 아니다.
    assert.deepEqual(sp('*웃는다.* a@b.com "안녕"'), ["N:웃는다. a@b.com", 'D:"안녕"']);
  });

  test("스트리밍으로 자라는 동안 표시 글자가 한 번도 보이지 않는다", () => {
    const full = '*문이 열린다.* @민재@ "어디 가?"\n@서윤@\n"매점." *웃는다.*';
    for (let n = 1; n <= full.length; n++) {
      const segments = segmentReply(full.slice(0, n), { streaming: true, speakers: ROSTER });
      if (!segments) continue;
      assert.ok(!segmentsText(segments).includes("@"), full.slice(0, n));
    }
  });

  test("표시가 없는 답변은 화자 읽기를 켜도 조각이 글자 그대로 같다", () => {
    const bodies = [
      '*고개를 든다.* "왔네?" *손을 흔든다.*',
      '그가 "안녕"이라고 말했다. "잘 가."\n\n그는 문을 닫았다.',
      "*웃는다.* 안녕? *손을 흔든다.*\n오늘 뭐 해?",
      '*상태창.*\n\n| 이름 | 호감도 |\n|---|---|\n| 서준 | 50 |\n\n```\ncode "x"\n```\n\n"됐지?"',
      '# 제목\n\n- 하나\n- 둘\n\n> 인용 "a"\n\n「좋아」 *끄덕인다* 『그래』 “응” **"멈춰"** ***쾅***',
      '*웃는다.*\nimg:smile 본문 뒤 글\n"안녕 `코드` **굵게**"',
      "안녕? 오늘은 뭐 했어?",
      '메일은 a@b.com 이에요. "알겠어"',
    ];
    for (const body of bodies) {
      for (const streaming of [false, true]) {
        const opts = { images: images(), streaming };
        assert.deepEqual(segmentReply(body, { ...opts, speakers: ROSTER }), segmentReply(body, opts), body);
      }
    }
    const body = '*문을 연다.*\n"들어와."';
    assert.deepEqual(segmentReply(body, { slotAt: 8, speakers: ROSTER }), segmentReply(body, { slotAt: 8 }));
  });

  test("명단에 있는 이름은 표시 뒤에 지문이 와도 화자로 읽는다", () => {
    assert.deepEqual(sp('@민재@ *고개를 든다* "대사"'), ["N:고개를 든다", 'D@민재:"대사"']);
    assert.deepEqual(sp('@재@ **천천히** "왔어?"'), ["N:천천히", 'D@재:"왔어?"']);
    // 명단에 없는 조연은 대사 바로 앞에 쓴 표시만 읽는다. 글 노드 끝(지문 앞)을 줄 끝으로 보지 않는다.
    assert.deepEqual(sp('@점원@ *웃는다* "어서 오세요"'), ["N:@점원@ 웃는다", 'D:"어서 오세요"']);
    assert.deepEqual(sp('@점원@ "어서 오세요"'), ['D@점원:"어서 오세요"']);
  });

  test("공백이 든 이름은 명단에 있을 때만 화자로 읽는다", () => {
    assert.deepEqual(sp('@Kai Park@ "Hi"'), ['D@Kai Park:"Hi"']);
    assert.deepEqual(sp('@Kai Park@ *웃는다* "Hi"'), ["N:웃는다", 'D@Kai Park:"Hi"']);
    assert.deepEqual(sp('@Lee Joon@ "Hi"'), ['N:@Lee Joon@', 'D:"Hi"']);
  });

  test("메일 주소·SNS 아이디가 섞인 줄에서도 진짜 표시만 화자로 읽는다", () => {
    assert.deepEqual(sp('*웃는다.* @minjae_01 계정 말고 help@areun.ai로 연락해. @민재@ "알겠어"'), [
      "N:웃는다. @minjae_01 계정 말고 help@areun.ai로 연락해.",
      'D@민재:"알겠어"',
    ]);
    assert.deepEqual(sp('팔로우는 @minjae_01 @서윤@ "고마워"'), ["N:팔로우는 @minjae_01", 'D@서윤:"고마워"']);
    assert.deepEqual(sp('"@minjae_01@ 맞지?" *고개를 끄덕인다.*'), ['D:"@minjae_01@ 맞지?"', "N:고개를 끄덕인다."]);
    // 인라인 코드 속 표시는 글자 그대로 둔다 (코드 노드 글은 @민재@ 그대로).
    assert.deepEqual(sp('*웃는다.* "`@민재@`는 표시야"'), ["N:웃는다.", 'D:"@민재@는 표시야"']);
  });

  test("말풍선이 보여 주는 글은 같은 명단의 stripSpeakerMarkers와 같다 (글자 수 계산과 화면이 맞는다)", () => {
    const bodies = [
      '@민재@ *고개를 든다* "대사"',
      '@점원@ *웃는다* "어서 오세요"',
      '*웃는다.* @minjae_01 계정 말고 help@areun.ai로 연락해. @민재@ "알겠어"',
      '@Kai Park@ *웃는다* "Hi"\n@Lee Joon@ "Hi"',
      '@서윤@\n"매점."',
    ];
    const squash = (t: string) => t.replace(/[\s*]/g, "");
    for (const body of bodies) {
      assert.equal(squash(segmentsText(segmentReply(body, { speakers: ROSTER })!)), squash(plainText(stripSpeakerMarkers(body, ROSTER))), body);
    }
  });

  test("화자가 다르면 묶음을 나누고, speakerKey로 같은 인물로 볼 수 있다", () => {
    const segments = segmentReply('@민재@ "안녕"\n@재@ "왔어?"\n@서윤@ "응"', { speakers: ROSTER })!;
    assert.deepEqual(
      groupSegments(segments).map((r) => (r.type === "dialogue" ? `${r.speaker}:${r.lines.length}` : r.type)),
      ["민재:1", "재:1", "서윤:1"],
    );
    // 별명(재)을 공식 이름(민재)으로 맞추면 한 묶음이다.
    assert.deepEqual(
      groupSegments(segments, (s) => (s === "재" ? "민재" : (s ?? ""))).map((r) => (r.type === "dialogue" ? r.lines.length : r.type)),
      [2, 1],
    );
  });
});

describe("AI가 쓴 이용자 역과 화자 미상", () => {
  const speakers = chatRoster([], "현", "한 지우");
  const opts = { speakers, source: "assistant" } as const;
  test("카드 없는 방, 기존 대화와 스트리밍에서 앞 대사의 얼굴을 다음 인용에 넘기지 않는다", () => {
    assert.deepEqual(seg('@현@ "뭐 해?" *지우가 웃는다.* "그냥." @한 지우@ "응."', opts),
      ['D@현:"뭐 해?"', "N:지우가 웃는다.", 'D:"그냥."', 'D@한 지우:"응."']);
    assert.deepEqual(seg('@이용자@ "응" @현', { ...opts, streaming: true }), ['D@이용자:"응"']);
    assert.deepEqual(seg('@현@ "누구야?"\n@한 지우@ 나야.', opts), ['D@현:"누구야?"', "D~@한 지우:나야."]);
    assert.deepEqual(seg("내가 놀라서 돌아봤다.", opts), ["D~:내가 놀라서 돌아봤다."]);
  });
  test("따옴표 없는 AI 대사도 화자 표식을 한 번만 쓰고 다음 표식은 보존한다", () => {
    for (const [tail, expected] of [['"그냥."', 'D:"그냥."'], ['그냥.', 'D~:그냥.']]) {
      assert.deepEqual(seg('@현@ 뭐 해? *지우가 웃었다.* ' + tail, opts), ["D~@현:뭐 해?", "N:지우가 웃었다.", expected]);
    }
    assert.deepEqual(seg('@현@ 뭐 해? @현@ "거기 있어?" @이용자@ 응.', opts), ["D~@현:뭐 해?", 'D@현:"거기 있어?"', "D~@이용자:응."]);
  });
  test("명단·페르소나·주인공이 겹쳐도 이용자 역에 캐릭터 얼굴을 붙이지 않는다", () => {
    const resolve = speakerResolver({ mainName: "현", userName: "현", cast: [], images: [] });
    for (const name of ["현", "이용자", "user", "유저"]) assert.equal(resolve(name)?.player, true);
    assert.deepEqual(resolve("점원"), { name: "점원" });
  });
});
