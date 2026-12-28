import assert from "node:assert/strict";
import { it } from "node:test";
import { explicitTransferFields, initialTransferChoices, reviewTransfer, transferPatch, TRANSFER_MAX_BYTES } from "@/lib/character-transfer";
import { CHARACTER_PROMPT_MAX, SCENARIOS_MAX } from "@/lib/config";
import { checkDraft, emptyDraft, emptyScenario } from "@/lib/validation/character";
import { emptyGame } from "@/lib/validation/game";

it("원문과 알 수 없는 소제목은 비공개로 두고 이름 자리 교정은 선택한 글에만 적용한다", () => {
  const draft = emptyDraft();
  const raw = "\uFEFF이름: 연우\r\n[작품 소개]\r\n서점 주인\n## 설정\n[user]를 기다린다.\n[기억]\n첫 책의 비밀\n첫 상황: 비가 오고 있다.\n첫 대사: <USER>, 들어와.";
  const original = reviewTransfer(raw, draft);
  assert.equal(original.recommendation.mode, "character");
  assert.equal(original.rows.find(r => r.key === "firstMessage")?.text, "<USER>, 들어와.");
  const { rows } = reviewTransfer(raw, draft, true);
  const patch = transferPatch(draft, rows, "character");
  assert.equal(patch.name, "연우");
  assert.equal(patch.description, "서점 주인");
  assert.equal(patch.systemPrompt, "{{user}}를 기다린다.\n[기억]\n첫 책의 비밀");
  assert.equal(patch.scenarios?.[0].firstMessage, "{{user}}, 들어와.");
  for (const text of ["장면이 열리면 잠시 멈춘다.", "{user}의 편지", "{{char}}가 앉았다."]) {
    assert.deepEqual(transferPatch(draft, reviewTransfer(text, draft).rows, "character"), { systemPrompt: text });
  }
});

it("기존 내용이 있는 칸은 기본 해제하고 선택하지 않은 시작 설정, 이미지와 태그를 유지한다", () => {
  const draft = emptyDraft();
  draft.scenarios[0].firstMessage = "원래 대사";
  draft.scenarios.push(emptyScenario("별도 설정"));
  draft.tags = ["재회"];
  draft.images = [{ id: "my-image", url: "/files/mine.webp", emotion: "기본" }];
  const original = structuredClone(draft);
  const { rows } = reviewTransfer("첫 대사: 바뀐 대사\n첫 상황: 서점 앞\n태그: #재회 #일상", draft);
  const choices = initialTransferChoices(rows, false);
  const patch = transferPatch(draft, rows.filter((_, i) => choices[i]), "character");
  assert.equal(patch.scenarios?.[0].id, draft.scenarios[0].id);
  assert.equal(patch.scenarios?.[0].firstMessage, "원래 대사");
  assert.equal(patch.scenarios?.[0].situation, "서점 앞");
  assert.deepEqual(patch.scenarios?.[1], draft.scenarios[1]);
  assert.deepEqual(patch.tags, ["재회", "일상"]);
  assert.equal(patch.images, undefined);
  assert.deepEqual(draft, original);
});

it("카드 V2의 설명과 상황은 비공개로 두고 첫 대사를 분리하며 이미지는 가져오지 않는다", () => {
  const draft = emptyDraft();
  const card = JSON.stringify({ spec: "chara_card_v2", data: {
    name: "서은", description: "비밀", personality: "내성적", scenario: "정체를 감춘다.",
    first_mes: "복도에 선다.\n“기다렸어?”", avatar: "https://example.com/picture", creator_notes: "개인 메모",
    character_book: { entries: [
      { name: "밤", keys: ["밤"], content: "만남" },
      { name: "첫눈", keys: ["눈"], content: "추억", enabled: false },
    ] },
  } });
  const { rows } = reviewTransfer(card, draft);
  const patch = transferPatch(draft, rows, "character");
  assert.equal(patch.systemPrompt, "비밀\n\n내성적\n\n정체를 감춘다.");
  assert.equal(patch.description, undefined);
  assert.equal(patch.scenarios![0].situation + patch.scenarios![0].firstMessage, "복도에 선다.\n“기다렸어?”");
  assert.equal(patch.keywordBooks?.length, 1);
  assert.equal(patch.keywordBooks?.[0].title, "밤");
  assert.doesNotMatch(JSON.stringify(patch), /https:|메모|첫눈/);
});

it("아른 내보내기의 시작 장면과 로어북 본문을 옮기고 ID·공개 범위·소유권·접근 설정은 받지 않는다", () => {
  const draft = emptyDraft();
  const source = JSON.stringify({ format: "areun-character", version: 2, character: {
    id: "other", name: "혜성", description: "공개 소개", systemPrompt: "비밀", aiSummary: "요약",
    scenarios: [{ id: "other", firstMessage: "여기야", situation: "역 앞" }, { situation: "추가 장면" }],
    keywordBooks: [{ id: "other", title: "역", keywords: ["기차"], content: "비밀" }],
    isAdult: true, visibility: "public", isExclusive: true, worldId: "other", images: [{ url: "https://example.org" }],
    chatSettings: { commands: [{ name: "비밀" }] },
  } });
  const { rows, warnings } = reviewTransfer(source, draft);
  const patch = transferPatch(draft, rows, "character");
  assert.equal(patch.description, "공개 소개");
  assert.equal(patch.aiSummary, "요약");
  assert.match(warnings.join(" "), /성인 작품/);
  assert.equal(patch.scenarios?.[1].situation, "추가 장면");
  assert.doesNotMatch(JSON.stringify(patch), /other|isAdult|visibility|isExclusive|example|commands/);
  assert.equal(checkDraft({ ...draft, ...patch }, { publish: false }).ok, true);
});

it("AI 정리는 공개 칸을 기본 해제하고, 추천 유형을 바꾸면 게임 설정은 따라오지 않는다", () => {
  const draft = emptyDraft();
  const game = { ...emptyGame(), goal: "비밀을 밝혀라", quest: { condition: "달성", reward: "지도" } };
  const input = JSON.stringify({ name: "해원", publicDescription: "소개", systemPrompt: "설정",
    situation: "눈 내리는 날", firstMessage: "안녕", chatSettings: { game } });
  const { rows, recommendation } = reviewTransfer(input, draft);
  const choices = initialTransferChoices(rows, true);
  assert.deepEqual(rows.filter((_, i) => choices[i]).map(r => r.key), ["systemPrompt"]);
  assert.equal(recommendation.mode, "game");
  assert.match(rows[0].text, /지도/);
  assert.equal(transferPatch(draft, rows, "character").chatSettings, undefined);
  const patch = transferPatch(draft, rows, "game");
  assert.deepEqual(patch.chatSettings?.game, game);
  assert.equal(patch.systemTemplate, "simulation");
  assert.equal(patch.chatSettings?.modelConfig, draft.chatSettings.modelConfig);
});

it("게임 키워드는 근거를 보여 주고 상태창은 덮어쓰지 않는다. 잘못된 게임은 제외한다", () => {
  const draft = emptyDraft();
  const { rows, recommendation } = reviewTransfer("인벤토리에서 아이템을 꺼낸다.", draft);
  assert.match(recommendation.reason, /인벤토리/);
  assert.deepEqual(transferPatch(draft, rows, "game").chatSettings?.game, emptyGame());
  draft.chatSettings.statusWindow = { enabled: true, fields: [] };
  assert.throws(() => transferPatch(draft, rows, "game"), /상태창/);
  const invalid = reviewTransfer(JSON.stringify({ name: "서진", chatSettings: { game: { ...emptyGame(), xpPerLevel: -1 } } }), draft);
  assert.equal(invalid.rows.some(r => r.key === "game"), false);
  assert.match(invalid.warnings.join(" "), /제외/);
});

it("용량 초과, 주소, 깨진 JSON, 잘못된 글자와 길이 초과를 공개하거나 조용히 자르지 않는다", () => {
  const draft = emptyDraft();
  for (const input of ["", "https://example.com/a", '{"name":', "{name:}", "{}", "[]", "안녕\0", "가".repeat(Math.ceil(TRANSFER_MAX_BYTES / 3))]) {
    assert.throws(() => reviewTransfer(input, draft));
  }
  const text = "가".repeat(CHARACTER_PROMPT_MAX + 1);
  const { rows } = reviewTransfer(JSON.stringify({ name: "안\0녕", systemPrompt: text, tags: ["가".repeat(21)] }), draft);
  assert.equal(rows.find(row => row.key === "systemPrompt")?.text, text);
  assert.equal(rows.filter(row => row.error).length, 3);
  assert.throws(() => transferPatch(draft, rows, "character"));
  assert.throws(() => transferPatch(draft, [], "game"));
});

it("마크다운 제목 아래 이름 표기는 소제목으로 보지 않는다", () => {
  const draft = emptyDraft();
  const { rows } = reviewTransfer("## 이름: 동희\n## 첫 대사\n[user]님 왔어요?", draft, true);
  const patch = transferPatch(draft, rows, "character");
  assert.equal(patch.name, "동희");
  assert.equal(patch.scenarios?.[0].firstMessage, "{{user}}님 왔어요?");
  assert.equal(patch.systemPrompt, undefined);
});

it("소개 뒤의 비공개 소제목을 본문에 섞지 않고 원문 속 공개 문구가 여러 줄이면 직접 선택받는다", () => {
  const draft = emptyDraft();
  for (const heading of ["**비공개 설정**", "## __비밀 설정__", "숨겨진 설정", "**시스템 프롬프트:**", "- [비공개]", "### 비밀"]) {
    const raw = ["**작품 소개:** 첫눈에 만난 두 사람", "", heading, "범인은 동료다", "첫 대사: 어서 와."].join("\n");
    const { rows } = reviewTransfer(raw, draft);
    const patch = transferPatch(draft, rows, "character");
    assert.equal(patch.description, "첫눈에 만난 두 사람", heading);
    assert.match(patch.systemPrompt!, /범인은 동료다/, heading);
    assert.equal(patch.scenarios?.[0].firstMessage, "어서 와.");
  }
  const { rows } = reviewTransfer("작품 소개: 여름에 만난 두 사람\n다음 이야기\n첫 상황: 여름방학\n첫 대사: 누구세요?", draft);
  const choices = initialTransferChoices(rows, false);
  assert.equal(choices[rows.findIndex(row => row.key === "description")], false);
  assert.equal(choices[rows.findIndex(row => row.key === "firstMessage")], true);
  assert.equal(transferPatch(draft, rows, "character").description, "여름에 만난 두 사람\n다음 이야기");
});

it("비공개 제목의 하위 공개 필드명과 태그는 기본 변환과 AI 정리 모두 비공개로 보존한다", () => {
  const draft = emptyDraft();
  for (const secret of [
    "## 비공개 설정\n- 이름: 황도윤\n- 소개: 암호 7304\n- 태그: #비밀사건",
    "## 비공개 설정\n### 소개\n암호 7304\n### 태그\n#비밀사건",
    "## 비밀 설정\n  이름: 황도윤\n  소개: 암호 7304\n  태그: #비밀사건",
    "비공개 설정:\n이름: 황도윤\n한 줄 소개: 암호 7304\n태그: #비밀사건",
  ]) {
    const raw = secret + "\n## 공개 소개\n항구의 의뢰\n태그: #추리";
    const { rows } = reviewTransfer(raw, draft);
    const selected = initialTransferChoices(rows, false);
    const patch = transferPatch(draft, rows.filter((_, i) => selected[i]), "character");
    assert.match(patch.systemPrompt!, /암호 7304/);
    assert.match(patch.systemPrompt!, /비밀사건/);
    assert.equal(patch.name, undefined);
    assert.equal(patch.tagline, undefined);
    assert.equal(patch.description, "항구의 의뢰");
    assert.deepEqual(patch.tags, ["추리"]);
    assert.deepEqual(explicitTransferFields(raw).tags, ["추리"]);
  }
});

it("그림 목록이 없는 일반 원문과 JSON도 주소를 그대로 가져오지 않는다", () => {
  const draft = emptyDraft();
  for (const raw of [
    "작품 소개: /files/u/secret.png",
    "한 줄 소개: https://a.test/p.png",
    JSON.stringify({ publicDescription: "표지 /seed/u.jpg", name: "blob:abcd", tagline: "data:image/png;base64,abc" }),
    JSON.stringify({ publicDescription: "![원본](//cdn.test/private.png)" }),
  ]) {
    const { rows } = reviewTransfer(raw, draft);
    assert.ok(rows.length > 0 && rows.every(row => row.error?.includes("주소")));
    assert.equal(initialTransferChoices(rows, false).some(Boolean), false);
    assert.throws(() => transferPatch(draft, rows, "character"));
  }
});

it("외부 에셋과 비공개 인물·세계관·단축어는 초안에 옮기지 않고 본문에 노출될 이미지 주소도 막는다", () => {
  const draft = emptyDraft();
  const hidden = "https://example.com/hidden.webp";
  const raw = JSON.stringify({ format: "areun-character", character: {
    name: "유해원", description: "표지 " + hidden, systemPrompt: "서점 주인",
    images: [{ url: hidden, hidden: true }], coverImage: "/files/cover.png",
    world: { prompt: "비밀 배경" }, cast: [{ hideOnProfile: true, profile: "비밀 인물" }],
    chatSettings: { commands: [{ instruction: "비밀 지시" }], statusWindow: { template: "비밀 양식" } },
    scenarios: [{ situation: "서점", firstMessage: "/files/cover.png" }],
  } });
  const { rows } = reviewTransfer(raw, draft);
  assert.equal(rows.filter(row => row.error?.includes("이미지 주소")).length, 2);
  const choices = initialTransferChoices(rows, false);
  const patch = transferPatch(draft, rows.filter((_, i) => choices[i]), "character");
  assert.doesNotMatch(JSON.stringify(patch), /비밀|hidden|files|images|cover|world|cast|commands/);
});

it("아른 게임 이식에서 게임 설정을 빼면 원본 수치와 비밀 규칙 대신 기본값만 남긴다", () => {
  const draft = emptyDraft();
  const game = { ...emptyGame(), xpPerLevel: 37, rules: "룬을 감춘다.", items: [] };
  const raw = JSON.stringify({ format: "areun-character", character: {
    name: "미로", chatSettings: { game, statusWindow: { title: "기존 상태창" } },
  } });
  const { rows } = reviewTransfer(raw, draft);
  assert.equal(transferPatch(draft, rows, "game").chatSettings?.game?.xpPerLevel, 37);
  const without = rows.filter(row => row.key !== "game");
  const patch = transferPatch(draft, without, "game");
  assert.deepEqual(patch.chatSettings?.game, emptyGame());
  assert.doesNotMatch(JSON.stringify(patch), /기존 상태창|룬을|37/);
  assert.equal(transferPatch(draft, without, "character").chatSettings, undefined);
});

it("아른의 여러 장면은 원래 제목·대사 경계·가이드와 추천 답변을 보존하고 인물과 이미지 ID를 버린다", () => {
  const draft = emptyDraft();
  const scenes = Array.from({ length: SCENARIOS_MAX }, (_, i) => ({
    title: "새벽 " + i, situation: `서점 ${i}\n`, firstMessage: "[user]님, 오셨군요.",
    date: "겨울", location: "광장", playGuide: "문을 밀어 보세요.", replySuggestions: ["네", "안녕하세요."],
    id: "foreign-id", firstSpeakerId: "foreign-speaker", castIds: ["foreign-cast"], imageId: "foreign-image",
    recommendedPersonas: [{ name: "외부", description: "사용하지 않음" }],
  }));
  const raw = JSON.stringify({ format: "areun-character", character: { scenarios: scenes } });
  const { rows, slots } = reviewTransfer(raw, draft, true);
  assert.equal(rows.length, SCENARIOS_MAX);
  assert.equal(slots, SCENARIOS_MAX);
  assert.equal(rows.every(row => row.key === "scene" && !row.private), true);
  assert.equal(initialTransferChoices(rows, true, slots).some(Boolean), false);
  const patch = transferPatch(draft, rows, "character");
  assert.doesNotMatch(JSON.stringify(patch), /foreign|사용하지 않음/);
  const imported = patch.scenarios!;
  assert.equal(new Set(imported.map(s => s.id)).size, SCENARIOS_MAX);
  for (const [i, scene] of imported.entries()) {
    assert.equal(scene.title, scenes[i].title);
    assert.equal(scene.situation, scenes[i].situation);
    assert.equal(scene.firstMessage, "{{user}}님, 오셨군요.");
    assert.deepEqual(scene.replySuggestions, scenes[i].replySuggestions);
    assert.equal(scene.playGuide, scenes[i].playGuide);
    assert.equal(scene.date, scenes[i].date);
    assert.equal(scene.location, scenes[i].location);
  }
  assert.equal(checkDraft({ ...draft, ...patch }, { publish: false }).ok, true);
});

it("카드의 대체 인사는 마지막 따옴표에서 나누고, 중복·빈 상황을 알려 주며 남은 자리 안에서 골라 옮긴다", () => {
  const draft = emptyDraft();
  draft.scenarios[0].firstMessage = "기존 대사";
  const { rows, slots, warnings } = reviewTransfer(JSON.stringify({ spec: "chara_card_v2", data: {
    first_mes: "만나서 반가워.",
    alternate_greetings: ["눈이 온다.\n“안녕?”", "만나서 반가워.", "첫차를 탔다.\n“같이 갈래?”", "새 인사"],
  } }), draft);
  assert.equal(slots, SCENARIOS_MAX - 1);
  assert.match(rows[0].notice!, /첫 상황/);
  assert.match(rows[2].error!, /같은 장면/);
  assert.match(warnings.join(), /기존 장면/);
  assert.equal(initialTransferChoices(rows, false, slots).filter(Boolean).length, slots);
  assert.throws(() => transferPatch(draft, rows.filter(r => !r.error), "character"), /시작 장면/);
  const patch = transferPatch(draft, [rows[1], rows[3]], "character");
  assert.equal(patch.scenarios?.[0].firstMessage, "기존 대사");
  assert.equal(patch.scenarios?.[1].situation, "눈이 온다.\n");
  assert.equal(patch.scenarios?.[2].firstMessage, "“같이 갈래?”");
});

it("추가 장면의 용량과 주소를 검사하고 잘못된 장면을 제외해도 나머지는 새 ID로 가져온다", () => {
  const draft = emptyDraft();
  const { rows } = reviewTransfer(JSON.stringify({ character: { scenarios: [
    { firstMessage: "가".repeat(501) }, { firstMessage: "링크", playGuide: "https://example.com/pic" },
    { firstMessage: "금지", replySuggestions: ["비밀 /files/asset.png"] },
    { firstMessage: "많은 답변", replySuggestions: ["1", "2", "3", "4"] },
    { firstMessage: "정상" },
  ] } }), draft);
  const selected = initialTransferChoices(rows, false);
  assert.deepEqual(selected, [false, false, false, false, true]);
  assert.match(rows[0].error!, /한도/);
  assert.match(rows[1].error!, /주소/);
  assert.match(rows[2].error!, /주소/);
  const patch = transferPatch(draft, rows.filter((_, i) => selected[i]), "character");
  assert.equal(patch.scenarios?.length, 1);
  assert.equal(patch.scenarios?.[0].firstMessage, "정상");
});
