import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CharacterImage } from "@/db/schema";
import { buildSystemPrompt, publicImageCodes } from "@/lib/ai/prompt";
import { bodyChars, extractDialogue, parseAssistantText } from "@/lib/chat-format";
import { collectImages, imageAssets, parseMarkdown, SITE_IMAGE_PREFIXES } from "@/lib/chat-markdown";
import { checkDraft, emptyDraft } from "@/lib/validation/character";

const IMAGES: CharacterImage[] = [
  { id: "main", url: "/files/u/1/main.webp", emotion: "기본", code: "main" },
  { id: "smile", url: "/files/u/1/smile.webp", emotion: "웃음", code: "smile" },
  { id: "secret", url: "/files/u/1/secret.webp", emotion: "고백", code: "confess", hidden: true },
  { id: "nocode", url: "/files/u/1/nocode.webp", emotion: "화남" },
];

describe("parseAssistantText + 마크다운", () => {
  const raw = [
    '<status date="10월 14일 저녁" location="옥상" emotion="웃음"/>',
    "**[INFO]**",
    "| 호감도 | 80 |",
    "|---|---|",
    "img:smile",
    '*바람이 분다.* "왔네?"',
    '<image scene="girl on rooftop at dusk"/>',
    "---",
    "img:confess",
  ].join("\n");

  test("status는 메타로, <image scene/> 자리는 위치로 빼고 나머지 본문은 마크다운으로 읽는다", () => {
    const { meta, body, image } = parseAssistantText(raw);
    assert.deepEqual(meta, { date: "10월 14일 저녁", location: "옥상", emotion: "웃음" });
    assert.equal(image?.scene, "girl on rooftop at dusk");
    assert.ok(!body.includes("<status") && !body.includes("<image"));
    assert.equal(body.slice(image!.at).trimStart().startsWith("---"), true);

    const blocks = parseMarkdown(body, { images: { assets: imageAssets(IMAGES), allowedPrefixes: SITE_IMAGE_PREFIXES, max: 10 } });
    assert.deepEqual(
      blocks.map((b) => b.type),
      ["paragraph", "table", "paragraph", "hr", "paragraph"],
    );
    assert.deepEqual(collectImages(blocks).map((i) => i.assetId), ["smile", "secret"]);
  });

  test("<think>는 지우고, 스트리밍 중 덜 온 status·image 태그는 감춘다", () => {
    assert.deepEqual(parseAssistantText("<think>계획</think><status emotion=\"웃음\"/>\n안녕").body, "안녕");
    assert.equal(parseAssistantText("<stat").body, "");
    assert.equal(parseAssistantText('<status emotion="웃음"/>\n안녕 <ima').body, "안녕 ");
  });

  test("답변 길이 차감용 본문 글자 수: 화면에 그려지는 글자만 센다 (상태 태그·생각·이미지·마크다운 기호 제외, 공백 포함)", () => {
    // 화면 글자: [INFO] · 표 머리 '호감도 80' · 바람이 분다. "왔네?" (이미지·구분선은 글자가 아니다), 문단 사이 줄바꿈 2개씩
    assert.equal(bodyChars(raw), 6 + 2 + 6 + 2 + 13);
    assert.equal(bodyChars('<think>길게 생각</think><status emotion="웃음"/>\n  안녕 하세요  \n'), 6);
    assert.equal(bodyChars('<status emotion="웃음"/>\n가나\n![](img:smile)\nIMG:main\n다'), 4);
    assert.equal(bodyChars('*웃는다* "안녕"'), 8);
    assert.equal(bodyChars(""), 0);
  });

  test("줄 중간의 이미지·링크 주소도 세지 않는다 (화면이 그리지 않는 글자로 추가 차감·잘림 환불 기준을 넘기지 않게)", () => {
    const prose = "가".repeat(1500);
    assert.equal(bodyChars(`${prose}![장면](https://example.com/${"a".repeat(120)}.png)`), 1500);
    assert.equal(bodyChars(`${prose} img:smile`), 1500);
    assert.equal(bodyChars(`${prose}[보기](https://example.com/${"b".repeat(80)})`), 1502);
  });

  test("본문 이미지 설정을 주면 코드 뒤에 붙은 글자를 화면처럼 나눠 센다", () => {
    const images = { assets: imageAssets(IMAGES), allowedPrefixes: SITE_IMAGE_PREFIXES, max: 10 };
    assert.equal(bodyChars("img:smile그녀가 웃는다", images), 7);
    // 모르는 코드면 붙은 글자까지 이미지 자리로 보고 숨긴다(화면과 같다).
    assert.equal(bodyChars("img:smile그녀가 웃는다"), 3);
  });

  test("음성 듣기: 대사만, 대사가 없으면 기호·이미지를 뺀 본문", () => {
    assert.equal(extractDialogue('*웃는다* "**정말?**" img:smile'), "정말?");
    assert.equal(extractDialogue("**알림**\nimg:smile\n| 호감도 | 80 |\n|---|---|"), "알림\n\n호감도 80");
  });
});

describe("프롬프트의 이미지 코드 목록", () => {
  const character = {
    name: "윤서하",
    description: "",
    systemPrompt: "",
    details: {},
    images: IMAGES,
    keywordBooks: [],
  };

  test("공개 에셋의 코드와 감정 라벨만 알려 준다 (비공개·코드 없는 에셋 제외)", () => {
    assert.deepEqual(publicImageCodes(IMAGES), [
      { code: "main", label: "기본" },
      { code: "smile", label: "웃음" },
    ]);
    const prompt = buildSystemPrompt({ character, outputLevel: 2, adultLevel: null });
    assert.match(prompt, /img:코드/);
    assert.match(prompt, /main\(기본\), smile\(웃음\)/);
    assert.doesNotMatch(prompt, /confess/);
    assert.doesNotMatch(prompt, /secret\.webp|\/files\//);
  });

  test("코드가 없으면 이미지 코드 안내를 넣지 않는다 (기존 캐릭터는 그대로)", () => {
    const plain = { ...character, images: IMAGES.map((image) => ({ ...image, code: undefined })) };
    assert.doesNotMatch(buildSystemPrompt({ character: plain, outputLevel: 2, adultLevel: null }), /img:코드/);
  });
});

describe("캐릭터 초안의 이미지 코드 검증", () => {
  const draftWith = (images: { id: string; url: string; emotion: string; code?: string }[]) => ({ ...emptyDraft(), images });

  test("형식·중복(대소문자 무시)을 막는다", () => {
    const bad = checkDraft(
      draftWith([
        { id: "a", url: "/files/u/1/a.png", emotion: "기본", code: "smile" },
        { id: "b", url: "/files/u/1/b.png", emotion: "웃음", code: "SMILE" },
      ]),
      { publish: false },
    );
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.deepEqual([bad.tab, bad.index], ["assets", 1]);

    const space = checkDraft(draftWith([{ id: "a", url: "/files/u/1/a.png", emotion: "기본", code: "웃 음" }]), { publish: false });
    assert.equal(space.ok, false);
  });

  test("빈 코드와 한글·숫자·_- 코드는 통과한다", () => {
    const ok = checkDraft(
      draftWith([
        { id: "a", url: "/files/u/1/a.png", emotion: "기본", code: "" },
        { id: "b", url: "/files/u/1/b.png", emotion: "웃음", code: "웃음_01-a" },
        { id: "c", url: "/files/u/1/c.png", emotion: "화남" },
      ]),
      { publish: false },
    );
    assert.equal(ok.ok, true);
  });
});
