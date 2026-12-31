import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARACTER_AI_SUMMARY_MAX, CHARACTER_DESCRIPTION_MAX } from "@/lib/config";
import { canPreview, DEFAULT_MODEL_CONFIG, DRAFT_LIMITS, emptyCastMember, emptyDraft, emptyKeywordBook, emptyScenario, type CharacterDraft } from "@/lib/validation/character";
import { emptyGame } from "@/lib/validation/game";
import { draftKey, hasHiddenSettings, previewMissing, withRecommendedModel } from "./editor-frame";
import { patchAffinity } from "./simple-draft";
import type { EditorModel } from "./types";

function readyDraft(): CharacterDraft {
  const draft = emptyDraft();
  draft.name = "이서안";
  draft.description = "사진관에서 다시 만난 사람";
  draft.systemPrompt = "무심한 반말을 쓴다.";
  draft.images = [{ id: "main", url: "/files/main.png", emotion: "기본" }];
  Object.assign(draft.scenarios[0], { situation: "종이 울렸다.", firstMessage: "늦었네." });
  return draft;
}
const labels = (draft: CharacterDraft, index = 0, simple = true) => previewMissing(draft, index, simple).map(item => item.label);

test("빈 작품의 채팅 테스트 안내는 비어 있는 칸을 화면의 이름으로 모두 알린다", () => {
  assert.deepEqual(labels(emptyDraft()), ["캐릭터 이름", "작품 소개", "대표 이미지", "성격과 말투", "첫 상황", "첫 대사"]);
  assert.equal(labels(emptyDraft(), 0, false)[3], "상세 프롬프트");
  const game = emptyDraft();
  game.chatSettings.game = emptyGame();
  assert.deepEqual(labels(game).slice(0, 4), ["게임 제목", "작품 소개", "대표 이미지", "세계관과 등장인물"]);
});

test("빈 항목 안내가 비어 있을 때만 채팅 테스트를 보낼 수 있다", () => {
  const cases: [string, (draft: CharacterDraft) => void][] = [
    ["다 채움", () => {}],
    ["이름", d => { d.name = " "; }],
    ["소개", d => { d.description = ""; }],
    ["소개 한도", d => { d.description = "가".repeat(CHARACTER_DESCRIPTION_MAX + 1); }],
    ["이미지", d => { d.images = []; }],
    ["설정", d => { d.systemPrompt = "\n"; }],
    ["요약 한도", d => { d.aiSummary = "가".repeat(CHARACTER_AI_SUMMARY_MAX + 1); }],
    ["장면 없음", d => { d.scenarios = []; }],
    ["장면 이름", d => { d.scenarios[0].title = ""; }],
    ["첫 상황", d => { d.scenarios[0].situation = ""; }],
    ["첫 상황 한도", d => { d.scenarios[0].situation = "가".repeat(DRAFT_LIMITS.situation + 1); }],
    ["첫 대사", d => { d.scenarios[0].firstMessage = ""; }],
    ["첫 대사 한도", d => { d.scenarios[0].firstMessage = "가".repeat(DRAFT_LIMITS.firstMessage + 1); }],
    ["페르소나 짝", d => { d.scenarios[0].recommendedPersonas = [{ name: "의뢰인", description: "" }]; }],
    ["등록 설정은 보지 않음", d => { d.visibility = ""; d.tags = []; }],
  ];
  for (const [name, change] of cases) {
    const draft = readyDraft();
    change(draft);
    for (const index of [0, 5]) assert.equal(previewMissing(draft, index, true).length === 0, canPreview(draft, index), name);
  }
});

test("고른 시작 설정에서 빠진 칸은 그 설정의 번호를 함께 준다", () => {
  const draft = readyDraft();
  draft.scenarios.push(emptyScenario("두 번째 만남"));
  assert.deepEqual(labels(draft, 0), []);
  assert.deepEqual(previewMissing(draft, 1, false).map(({ problem }) => [problem.tab, problem.field, problem.index]),
    [["start", "situation", 1], ["start", "firstMessage", 1]]);
});

test("숨긴 설정 안내는 상세 모드에서 넣은 값이 있을 때만 나온다", () => {
  assert.equal(hasHiddenSettings(emptyDraft()), false);
  const simple = readyDraft();
  Object.assign(simple, { visibility: "private", categoryId: "romance", tags: ["HL"], recommendedModel: "m1" });
  simple.chatSettings = patchAffinity(simple.chatSettings, { enabled: true, initial: 40 });
  simple.keywordBooks = [emptyKeywordBook(1)];
  simple.cast = [emptyCastMember()];
  assert.equal(hasHiddenSettings(simple), false);
  const game = readyDraft();
  game.systemTemplate = "simulation";
  game.chatSettings.game = emptyGame();
  assert.equal(hasHiddenSettings(game), false);

  const changes: ((d: CharacterDraft) => void)[] = [
    d => { d.tagline = "한 줄"; },
    d => { d.aiSummary = "요약"; },
    d => { d.worldId = "world"; },
    d => { d.details = { height: "180cm" }; },
    d => { d.details = { jobs: ["사진사"] }; },
    d => { d.images.push({ id: "smile", url: "/files/smile.png", emotion: "미소" }); },
    d => { d.cast = [{ ...emptyCastMember(), name: "한나" }]; },
    d => { d.keywordBooks = [{ ...emptyKeywordBook(1), keywords: ["필름"] }]; },
    d => { d.scenarios[0].replySuggestions = ["문을 연다"]; },
    d => { d.systemTemplate = "simulation"; },
    d => { d.chatSettings.commands = [{ id: "c", name: "일기", description: "", instruction: "쓴다" }]; },
    d => { d.chatSettings.statusWindow = { enabled: true, fields: [{ id: "hp", label: "체력" }] }; },
    d => { d.chatSettings.modelConfig = { ...DEFAULT_MODEL_CONFIG, mode: "individual" }; },
  ];
  changes.forEach((change, i) => {
    const draft = readyDraft();
    change(draft);
    assert.equal(hasHiddenSettings(draft), true, String(i));
  });
});

test("권장 모델이 비었거나 지금 없는 모델이면 기본 모델을 넣고, 쓸 수 있으면 그대로 둔다", () => {
  const model = (id: string, isDefault = false) => ({ id, isDefault }) as EditorModel;
  const models = [model("a"), model("b", true)];
  const draft = readyDraft();
  assert.equal(withRecommendedModel(draft, models).recommendedModel, "b");
  assert.equal(withRecommendedModel({ ...draft, recommendedModel: "closed" }, models).recommendedModel, "b");
  assert.equal(withRecommendedModel(draft, [model("a")]).recommendedModel, "a");
  const chosen = { ...draft, recommendedModel: "a" };
  assert.equal(withRecommendedModel(chosen, models), chosen);
  assert.equal(withRecommendedModel(draft, []), draft);
});

test("편집기가 채운 기본 모델만으로는 고친 것으로 보지 않는다", () => {
  const model = (id: string, isDefault = false) => ({ id, isDefault }) as EditorModel;
  const models = [model("a"), model("b", true)];
  for (const saved of ["", "closed"]) {
    const before = { ...readyDraft(), recommendedModel: saved };
    const filled = withRecommendedModel(before, models);
    assert.equal(filled.recommendedModel, "b");
    assert.equal(draftKey(filled, models), draftKey(before, models), saved);
    assert.notEqual(draftKey({ ...filled, name: "다른 이름" }, models), draftKey(before, models));
    assert.notEqual(draftKey({ ...filled, recommendedModel: "a" }, models), draftKey(before, models), "직접 고른 다른 모델은 바뀐 것");
  }
  const chosen = { ...readyDraft(), recommendedModel: "a" };
  assert.notEqual(draftKey({ ...chosen, recommendedModel: "b" }, models), draftKey(chosen, models));
});
