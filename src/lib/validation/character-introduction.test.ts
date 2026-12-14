import assert from "node:assert/strict";
import { it } from "node:test";
import { storedScenarios } from "@/app/(main)/character/stored-draft";
import { previewSetup } from "@/app/api/characters/preview/preview-draft";
import { buildSystemPrompt, scenarioOpening } from "@/lib/ai/prompt";
import { cardBlurb, publicIntroText, splitIntroduction } from "@/lib/character-intro";
import { openingLine } from "@/lib/home-quote";
import { changedFields, checkDraft, draftFromCharacter, draftFromUnknown, emptyDraft, withFreshIds, type CharacterDraft } from "./character";

const names = { user: "민준", char: "서하" };
const draft = emptyDraft();
draft.name = names.char;
draft.description = "기존 소개";
draft.details = { info: "부가 정보", jobs: ["서점 주인"] };
draft.systemPrompt = "대화 설정";
draft.scenarios[0].situation = "가".repeat(2000);
draft.scenarios[0].firstMessage = "나".repeat(500);
const original = { ...draft, aiSummary: null, scenarios: storedScenarios(draft.scenarios, draft.details) };

function system(d: CharacterDraft) {
  const setup = previewSetup(d, 0, names);
  return buildSystemPrompt({ character: setup.character, scenario: setup.scenario, adultLevel: null });
}

it("구작·이전 스냅샷의 공개 글은 한 번만 합치고 대화에 보내던 소개와 첫 장면을 보존한다", () => {
  for (const edited of [draftFromCharacter(original), draftFromUnknown({ ...draft, aiSummary: undefined })]) {
    assert.equal(edited.introMigrated, true);
    assert.equal(edited.description, "기존 소개\n\n부가 정보");
    assert.equal(edited.aiSummary, "기존 소개");
    assert.equal(edited.details.info, undefined);
    assert.deepEqual(edited.details.jobs, ["서점 주인"]);
    assert.equal(original.details.info, "부가 정보");
    const saved = checkDraft(edited, { publish: false });
    assert.ok(saved.ok);
    assert.equal(saved.data.introMigrated, undefined);
    const loaded = draftFromUnknown(saved.data);
    assert.equal(loaded.description, edited.description);
    assert.equal(loaded.aiSummary, "기존 소개");
    assert.equal(loaded.introMigrated, undefined);
    assert.equal(system(loaded), buildSystemPrompt({ character: original, scenario: original.scenarios[0], adultLevel: null }));
    const opening = previewSetup(loaded, 0, names).opening;
    assert.equal(opening, scenarioOpening(original.scenarios[0], names, [], { mainSpeaker: names.char, speakerMarkers: true }));
    assert.ok(opening.includes("가".repeat(2000)) && opening.includes("나".repeat(500)));
  }
});

it("공개 글만 수정하면 대화 프롬프트는 그대로이고, 비공개 글은 카드·대표 대사에 들어가지 않는다", () => {
  const current = draftFromCharacter(original);
  const edited = { ...current, description: "“이곳은 독자에게 열려 있어요.”" };
  assert.equal(system(current), system(edited));
  assert.deepEqual(changedFields(current, edited), ["description"]);
  const privateText = "“비공개로 작성한 시험 문구”";
  const separate = { ...edited, aiSummary: privateText };
  assert.deepEqual(changedFields(edited, separate), ["aiSummary"]);
  assert.equal(cardBlurb(separate), edited.description);
  assert.equal(cardBlurb({ ...separate, tagline: "짧은 글" }), "짧은 글");
  assert.equal(openingLine({ name: separate.name, description: publicIntroText(separate) }), "이곳은 독자에게 열려 있어요.");
  assert.ok(system(separate).includes(privateText));
  assert.ok(!system(separate).includes(edited.description));
  assert.equal(withFreshIds(draftFromUnknown(separate)).aiSummary, privateText);
  assert.equal(splitIntroduction(separate).aiSummary, privateText);
  const cleared = draftFromUnknown({ ...separate, aiSummary: "" });
  assert.equal(cleared.aiSummary, "");
  assert.doesNotMatch(system(cleared), /- 소개:/);
  assert.equal(draftFromUnknown({ ...separate, aiSummary: "가".repeat(501) }).aiSummary.length, 501);
});

it("추천은 시작 설정마다 3개까지 복제·복원하며 자동으로 AI에 보내지 않는다", () => {
  const d = draftFromCharacter(original);
  const before = system(d);
  const p = { name: "별".repeat(20), description: "밤".repeat(1000) };
  d.scenarios[0].recommendedPersonas = [p, p, p];
  const checked = checkDraft(d, { publish: false });
  assert.ok(checked.ok);
  const saved = storedScenarios(checked.data.scenarios, d.details);
  for (const copy of [draftFromUnknown(checked.data), withFreshIds(d), draftFromCharacter({ ...original, scenarios: saved })]) {
    assert.deepEqual(copy.scenarios[0].recommendedPersonas, [p, p, p]);
    assert.equal(system(copy), before);
  }
  for (const invalid of [[p, p, p, p], [{ ...p, name: p.name + "가" }], [{ ...p, description: p.description + "가" }]]) {
    d.scenarios[0].recommendedPersonas = invalid;
    assert.equal(checkDraft(d, { publish: false }).ok, false);
  }
});

it("짧은 단계는 850자와 더 짧은 작품 상한을 지키며 채우기 지시를 넣지 않는다", () => {
  const d = draftFromCharacter(original);
  const setup = previewSetup(d, 0, names);
  for (const [systemPrompt, expected] of [["일반 대화", "850자 이내"], ["답변은 최대 300자, 3문장 이내", "300자 이내·총 3문장 이내"]]) {
    const prompt = buildSystemPrompt({ character: { ...setup.character, systemPrompt }, adultLevel: null, replyChars: 850, shortReply: true });
    assert.ok(prompt.includes(expected));
    assert.doesNotMatch(prompt, /이 분량을 채운다/);
  }
});
