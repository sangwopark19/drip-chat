import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { creationSteps } from "@/components/character-editor/creation-steps";
import { patchAffinity } from "@/components/character-editor/simple-draft";
import { initialTransferChoices, reviewTransfer, transferPatch } from "@/lib/character-transfer";
import { SCENARIOS_MAX } from "@/lib/config";
import { emptyCastMember, emptyDraft, emptyScenario } from "@/lib/validation/character";
import { mobileCoverUrl, mobileStudioData } from "@/lib/validation/mobile-studio";
import { mobileTransfer, studioData, studioDraft, studioIssues, studioRequired, studioSteps, type Catalog } from "./studio-data";

const catalog: Catalog = {
  categories: [{ name: "일상", id: "slice" }],
  models: [
    { name: "빠른 모델", id: "fast", description: "간결한 답변", tier: "basic", cost: 1, supportsReasoning: false },
    { name: "기본", id: "model", description: "사건 전개", tier: "premium", cost: 2, supportsReasoning: true, isDefault: true },
  ],
  canUpload: true, canCreate: true, items: [],
};

test("일반 작품 설정만 전송하고 다시 열면 공개 범위와 게임·호감도 값이 유지된다", () => {
  for (const type of ["game", "character"] as const) {
    const draft = studioDraft(catalog, type);
    assert.equal(draft.recommendedModel, "model");
    if (type === "game") draft.chatSettings.game!.rules = "밤에 열쇠가 보인다";
    else draft.chatSettings = patchAffinity(draft.chatSettings, { enabled: false, initial: 21 });
    draft.isAdult = true;
    draft.isExclusive = true;
    draft.visibility = "private";
    draft.worldId = "keep-out";
    const data = studioData(draft);
    for (const field of ["isAdult", "visibility", "isExclusive", "worldId", "images", "chatSettings"]) {
      assert.equal(Object.hasOwn(data, field), false);
    }
    assert.notEqual(!!data.game, !!data.affinity);
    const next = studioDraft(catalog, type, {
      data: mobileStudioData.parse(data), draftId: "test", rev: 1, editable: true, visibility: "link",
    });
    assert.equal(next.visibility, "link");
    assert.equal(next.isAdult, false);
    assert.deepEqual(studioData(next), data);
  }
});

test("시작 장면 세 개와 인물·화자·로어북·명령·권장 출력·이미지 구도를 앱과 웹 초안 사이에 보존한다", () => {
  const draft = studioDraft(catalog, "character");
  draft.name = "달빛 서점";
  draft.tagline = "밤에 여는 서점";
  draft.aiSummary = "외곽 서점에서의 만남";
  draft.details = { jobs: ["책방지기"] };
  const coverId = randomUUID();
  const pictureId = randomUUID();
  const face = { x: 0.52, y: 0.24, zoom: 2 };
  draft.images = [
    { id: "cover", emotion: "표지", code: "cover", url: mobileCoverUrl(coverId), face },
    { id: "smile", emotion: "미소", code: "smile", url: mobileCoverUrl(pictureId), castId: "guide", face },
  ];
  draft.cast = [{ ...emptyCastMember(), id: "guide", name: "이안", imageId: "smile", aliases: ["안"], hideOnProfile: true }];
  draft.scenarios = ["서점", "광장", "도서관"].map((title, i) => ({
    ...emptyScenario(title), date: "11월", location: title, situation: title + "에서 만난다.",
    firstMessage: "어서 오세요 " + i, firstSpeakerId: "guide", castIds: ["guide"], playGuide: "서가를 살핀다.",
    replySuggestions: ["고마워요", "책 있나요?"], recommendedPersonas: [{ name: "여행자", description: "여행 중" }],
  }));
  draft.keywordBooks = [{ id: "book", title: "책갈피", content: "서랍에 있다", keywords: ["책갈피"] }];
  draft.chatSettings = {
    commands: [{ id: "map", name: "지도", description: "지도 보기", instruction: "현재 위치를 보여 준다." }],
    statusWindow: { enabled: true, fields: [{ id: "place", label: "위치", initial: "도시" }] },
    prioritizeUserKeywords: false, lorebookMax: 8,
    modelConfig: {
      mode: "individual", thinkingLevel: "low", outputLevel: 1,
      models: [{ model: "model", outputLevel: 1.5, thinkingLevel: "high" }],
    },
  };
  const json = JSON.stringify(studioData(draft, true));
  assert.doesNotMatch(json, /\/files\/|\.webp|blob:|"url"/);
  const data = mobileStudioData.parse(JSON.parse(json));
  assert.equal(data.coverId, coverId);
  assert.equal(data.assets?.[0].coverId, pictureId);
  assert.equal(data.firstMessage, data.scenarios?.[0].firstMessage);
  assert.equal(data.nonCommercial, true);
  const next = studioDraft(catalog, "character", { draftId: "test", rev: 1, editable: true, data });
  assert.deepEqual(next, draft);
  assert.deepEqual(mobileStudioData.parse(studioData(next, true)), data);
});

test("사라진 연결만 정리하고 빈 장면은 임시 저장한다. 숨김 파일과 외부 주소는 전송하지 않는다", () => {
  const draft = studioDraft(catalog, "character");
  const url = mobileCoverUrl(randomUUID());
  const cover = { id: "cover", emotion: "표지", code: "cover", url };
  const asset = { id: "aport", emotion: "미소", code: "aport", url: mobileCoverUrl(randomUUID()), castId: "removed" };
  draft.images = [cover, asset];
  draft.cast = [{ ...emptyCastMember(), id: "actor", imageId: "deleted" }];
  draft.scenarios = [{ ...emptyScenario("도착"), firstSpeakerId: "removed", castIds: ["removed", "actor"] }, emptyScenario()];
  const data = mobileStudioData.parse(studioData(draft));
  assert.equal(data.scenarios?.length, 2);
  assert.deepEqual(data.scenarios?.[0].castIds, ["actor"]);
  assert.equal(data.scenarios?.[0].firstSpeakerId, undefined);
  assert.equal(data.assets?.[0].castId, undefined);
  assert.equal(data.cast?.[0].imageId, undefined);
  for (const bad of ["https://example.invalid" + url, "blob:picture", "/files/other.webp", url + "?q=1", "/seed/test.svg"]) {
    assert.throws(() => studioData({ ...draft, images: [{ ...cover, url: bad }] }), /invalid_image/);
    assert.throws(() => studioData({ ...draft, images: [cover, { ...asset, url: bad }] }), /invalid_image/);
  }
  assert.throws(() => studioData({ ...draft, images: [cover, { ...asset, hidden: true }] }), /invalid_image/);
});

test("공유 이식 검토로 여러 시작 장면·로어북·한 줄 소개를 옮기고 성인 표시와 외부 링크는 거절한다", () => {
  const draft = emptyDraft();
  const card = {
    name: "사진사", description: "비공개 설정", first_mes: "안녕하세요",
    alternate_greetings: ["비가 와요", "눈이 와요", "맑은 하늘이에요"],
    character_book: { entries: [{ name: "필름", keys: ["사진"], content: "사진을 현상하세요." }] },
  };
  for (const source of [{ ...card, isAdult: true }, { spec: "chara_card_v2", data: { ...card, nsfw: true } }]) {
    assert.throws(() => mobileTransfer(reviewTransfer(JSON.stringify(source), draft)), /일반 작품/);
  }
  const preview = mobileTransfer(reviewTransfer(JSON.stringify(card), draft));
  assert.equal(preview.slots, SCENARIOS_MAX);
  const checked = initialTransferChoices(preview.rows, false, preview.slots);
  const patch = transferPatch(draft, preview.rows.filter((_, i) => checked[i]), "character");
  assert.equal(patch.scenarios?.length, SCENARIOS_MAX);
  assert.equal(patch.scenarios?.[0].id, draft.scenarios[0].id);
  assert.equal(new Set(patch.scenarios?.map(scene => scene.id)).size, SCENARIOS_MAX);
  assert.equal(patch.keywordBooks?.[0].title, "필름");
  assert.equal(patch.systemPrompt, card.description);
  assert.equal(patch.description, undefined);
  const tagline = mobileTransfer(reviewTransfer("한 줄 소개: 비", draft));
  assert.equal(transferPatch(draft, tagline.rows, "character").tagline, "비");
  const linked = mobileTransfer(reviewTransfer("소개: https://example.invalid", draft));
  assert.throws(() => transferPatch(draft, linked.rows, "character"), /가져올 수 있는 항목/);
});

test("웹과 앱 가이드의 순서와 이동 대상은 같고 앱에서는 업로드 가능 여부와 검토 절차를 안내한다", () => {
  for (const kind of ["transfer", "character", "game"] as const) {
    const steps = studioSteps(kind, true);
    const web = creationSteps(kind);
    assert.deepEqual(steps.map(({ title, tab, target }) => ({ title, tab, target })), web.map(({ title, tab, target }) => ({ title, tab, target })));
    assert.deepEqual(studioSteps(kind, false), steps.filter(s => !["character-main-image", "transfer-asset"].includes(s.target ?? "")));
    const text = steps.map(step => step.text).join("\n");
    assert.doesNotMatch(text, /비공개로 등록/);
    if (kind === "transfer") {
      assert.match(text, /AI 정리/);
    } else {
      assert.match(text, /AI 초안/);
      assert.match(text, /전체 이용가/);
      for (const target of ["transfer-cast", "transfer-lorebook", "transfer-command", "transfer-asset"]) {
        assert.ok(steps.some(step => step.target === target));
      }
    }
  }
});

test("검토 요청 전 확인할 항목은 버릴 빈 줄을 세지 않고 화면에 보이는 순서의 번호로 알린다", () => {
  const draft = studioDraft(catalog, "character");
  const messages = (canUpload: boolean) => studioIssues(draft, true, canUpload).map(issue => issue.field);
  assert.deepEqual(studioIssues(draft, false, true), []);
  assert.deepEqual(messages(true), ["image", ...messages(false)]);
  draft.scenarios = [{ ...emptyScenario("서점"), situation: "비가 온다.", firstMessage: "어서 와요." }, emptyScenario(""), { ...emptyScenario("광장"), situation: "종이 울린다." }];
  const [issue, ...rest] = studioRequired(draft, false).filter(p => p.tab === "start");
  assert.deepEqual([issue.field, issue.index, rest.length], ["firstMessage", 2, 0]);
  draft.scenarios[2].situation = "가".repeat(2001);
  assert.deepEqual(studioIssues(draft, true, false).map(p => p.field), ["situation"]);
});
