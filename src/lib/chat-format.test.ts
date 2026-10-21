import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CharacterImage } from "@/db/schema";
import { buildSystemPrompt, publicImageCodes } from "@/lib/ai/prompt";
import { extractDialogue, parseAssistantText } from "@/lib/chat-format";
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
    const prompt = buildSystemPrompt({ character, history: [], outputLevel: 2, allowAdult: false });
    assert.match(prompt, /img:코드/);
    assert.match(prompt, /main\(기본\), smile\(웃음\)/);
    assert.doesNotMatch(prompt, /confess/);
    assert.doesNotMatch(prompt, /secret\.webp|\/files\//);
  });

  test("코드가 없으면 이미지 코드 안내를 넣지 않는다 (기존 캐릭터는 그대로)", () => {
    const plain = { ...character, images: IMAGES.map((image) => ({ ...image, code: undefined })) };
    assert.doesNotMatch(buildSystemPrompt({ character: plain, history: [], outputLevel: 2, allowAdult: false }), /img:코드/);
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
