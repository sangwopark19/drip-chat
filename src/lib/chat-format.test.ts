import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CharacterImage } from "@/db/schema";
import { buildSystemPrompt, publicImageCodes } from "@/lib/ai/prompt";
import { bodyChars, emotionFace, extractDialogue, parseAssistantText, parseShortcut, SHORTCUTS, withoutShortcut } from "@/lib/chat-format";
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
    systemTemplate: "default",
    details: {},
    images: IMAGES,
    keywordBooks: [],
  };

  test("공개 에셋의 코드와 감정 라벨만 알려 준다 (비공개·코드 없는 에셋 제외)", () => {
    assert.deepEqual(publicImageCodes(IMAGES), [
      { code: "main", label: "기본" },
      { code: "smile", label: "웃음" },
    ]);
    const prompt = buildSystemPrompt({ character, replyChars: 1850, adultLevel: null });
    assert.match(prompt, /img:코드/);
    assert.match(prompt, /main\(기본\), smile\(웃음\)/);
    assert.doesNotMatch(prompt, /confess/);
    assert.doesNotMatch(prompt, /secret\.webp|\/files\//);
  });

  test("코드가 없으면 이미지 코드 안내를 넣지 않는다 (기존 캐릭터는 그대로)", () => {
    const plain = { ...character, images: IMAGES.map((image) => ({ ...image, code: undefined })) };
    assert.doesNotMatch(buildSystemPrompt({ character: plain, replyChars: 1850, adultLevel: null }), /img:코드/);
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
    if (!bad.ok) assert.deepEqual([bad.tab, bad.index], ["asset", 1]);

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

describe("채팅 단축어 읽기", () => {
  test("명령은 라벨에서 띄어쓰기를 뺀 모양이다 (입력창이 넣는 모양)", () => {
    assert.deepEqual(
      SHORTCUTS.map((s) => [s.command, s.label]),
      [
        ["/반복금지", "반복 금지"],
        ["/시간경과", "시간 경과"],
        ["/새로운사건", "새로운 사건"],
        ["/NPC생성", "NPC 생성"],
      ],
    );
    for (const s of SHORTCUTS) assert.equal(parseShortcut(`${s.command} `).shortcut, s);
  });

  test("메시지 맨 앞의 단축어와 나머지 글을 나눈다", () => {
    assert.deepEqual(parseShortcut("  /시간경과  비가 그친 뒤\n*우산을 접는다*"), {
      shortcut: SHORTCUTS[1],
      rest: "비가 그친 뒤\n*우산을 접는다*",
      multiple: false,
    });
    assert.equal(parseShortcut("/반복금지\n또?").rest, "또?");
  });

  test("라벨처럼 띄어 쓰거나 대소문자를 바꿔도 같은 단축어다", () => {
    assert.equal(parseShortcut("/시간 경과").shortcut?.label, "시간 경과");
    assert.equal(parseShortcut("/새로운 사건 누가 왔다").rest, "누가 왔다");
    assert.equal(parseShortcut("/npc생성").shortcut?.label, "NPC 생성");
    assert.equal(parseShortcut("/Npc 생성").shortcut?.label, "NPC 생성");
  });

  test("명령 뒤에 글자가 붙거나 맨 앞이 아니면 단축어가 아니다", () => {
    for (const text of ["/시간경과했다", "/반복금지어", "안녕 /시간경과", "/시간", "/"]) {
      const parsed = parseShortcut(text);
      assert.equal(parsed.shortcut, null, text);
      assert.equal(parsed.rest, text, text);
    }
  });

  test("한 메시지에 단축어가 둘 이상이면 multiple", () => {
    assert.equal(parseShortcut("/시간경과 /반복금지").multiple, true);
    assert.equal(parseShortcut("/시간경과 그리고\n/NPC 생성").multiple, true);
    assert.equal(parseShortcut("안녕 /시간경과 /반복금지").multiple, true);
    assert.equal(parseShortcut("/시간경과 /시간경과").multiple, false);
    assert.equal(parseShortcut("/시간경과 반복금지").multiple, false);
  });

  test("모델·요약·미리보기용 글은 명령을 빼고, 단축어만 보냈으면 이름을 괄호로 남긴다", () => {
    assert.equal(withoutShortcut("/새로운사건"), "(새로운 사건)");
    assert.equal(withoutShortcut("/새로운사건   "), "(새로운 사건)");
    assert.equal(withoutShortcut("/새로운사건 문 두드리는 소리"), "문 두드리는 소리");
    assert.equal(withoutShortcut("평범한 메시지"), "평범한 메시지");
  });
});

describe("답변 얼굴 (emotionFace)", () => {
  const faces = [
    { id: "cover", emotion: "표지" },
    { id: "smile", emotion: "웃음" },
    { id: "angry", emotion: "화남" },
  ];

  test("감정에 맞는 이미지", () => {
    assert.equal(emotionFace(faces, "웃음")?.id, "smile");
    assert.equal(emotionFace(faces, "화난")?.id, "angry");
  });

  test("맞는 감정이 없거나 감정이 없으면 대표 이미지(첫 장)", () => {
    assert.equal(emotionFace(faces, "슬픔")?.id, "cover");
    assert.equal(emotionFace(faces)?.id, "cover");
  });

  test("표지 말고 이미지가 한 장뿐이면 감정 이미지를 쓰지 않고 대표 이미지", () => {
    assert.equal(emotionFace(faces.slice(0, 2), "웃음")?.id, "cover");
  });

  test("이미지가 없으면 없음", () => {
    assert.equal(emotionFace([], "웃음"), undefined);
  });
});

describe("parseAssistantText 이름 자리 (names)", () => {
  const names = { user: "민준", char: "서하" };

  test("모델이 그대로 쓴 {{user}}·{{char}}를 본문·날짜·장소에서 이름으로 바꾸고 조사를 맞춘다", () => {
    const raw = '<status date="{{user}}의 생일" location="{{char}}의 방"/>\n{{char}}가 {{user}}를 본다.';
    const { meta, body } = parseAssistantText(raw, { names });
    assert.equal(meta.date, "민준의 생일");
    assert.equal(meta.location, "서하의 방");
    assert.equal(body, "서하가 민준을 본다.");
  });

  test("본문 속 그림 자리는 바뀐 글 길이에 맞춰 옮긴다", () => {
    const raw = '{{user}}가 웃었다.<image scene="smile"/>{{char}}도 웃었다.';
    const { body, image } = parseAssistantText(raw, { names });
    assert.equal(body, "민준이 웃었다.서하도 웃었다.");
    assert.equal(image?.at, "민준이 웃었다.".length);
  });

  test("names를 넘기지 않으면 원문 그대로다 (저장·차감용)", () => {
    assert.equal(parseAssistantText("{{user}}가 웃었다.").body, "{{user}}가 웃었다.");
  });
});
