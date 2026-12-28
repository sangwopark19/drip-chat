import assert from "node:assert/strict";
import { test } from "node:test";
import { activeStatusWindow, initialStatusWindow, statusWindowRule } from "@/lib/status-window";
import { canPreview, checkDraft, draftFromUnknown, emptyDraft, emptyScenario } from "@/lib/validation/character";
import { emptyGame } from "@/lib/validation/game";
import { CONDITION_MAX, exampleAction, patchAffinity, patchOpening, readAffinity } from "./simple-draft";

test("캐릭터챗·게임 예시는 대표 이미지를 넣으면 테스트할 수 있고 지워도 다른 설정이 남는다", () => {
  for (const game of [false, true]) {
    const draft = emptyDraft();
    draft.aiSummary = "비공개 인물 요약";
    draft.scenarios[0].playGuide = "원래 가이드";
    draft.scenarios[0].replySuggestions = ["직접 쓴 답변"];
    if (game) draft.chatSettings.game = emptyGame();
    const action = exampleAction(draft, game);
    assert.ok(action);
    const applied = { ...draft, ...action.patch };
    assert.equal(canPreview(applied), false);
    applied.images = [{ id: "main", url: "/files/example.png", emotion: "기본" }];
    assert.equal(canPreview(applied), true);
    assert.ok(checkDraft(applied, { publish: false }).ok);
    assert.equal(exampleAction({ ...applied, systemPrompt: applied.systemPrompt + "!" }, game), null);
    const undo = exampleAction(applied, game);
    assert.ok(undo);
    assert.deepEqual({ ...applied, ...undo.patch }, { ...draft, images: applied.images });
  }
});

test("간편 모드는 입력 중인 글, 꾸민 소개, 여러 장면을 예시로 바꾸지 않는다", () => {
  const draft = emptyDraft();
  assert.equal(exampleAction({ ...draft, name: "직접 쓴 이름" }, false), null);
  assert.equal(exampleAction({ ...draft, introFormat: "html" }, false), null);
  assert.equal(exampleAction({ ...draft, scenarios: [] }, false), null);
  draft.scenarios.push(emptyScenario("다른 시작"));
  assert.equal(exampleAction(draft, false), null);
});

test("장면 순서가 바뀌어도 해당 ID의 대사만 바꾸고 삭제된 장면은 되살리지 않는다", () => {
  const draft = emptyDraft();
  const previous = draft.scenarios[0];
  const scene = { ...emptyScenario("다른 시작"), castIds: ["actor"], firstSpeakerId: "actor", date: "1월 1일" };
  draft.scenarios = [scene, previous];
  const change = { firstMessage: "어디서 온 거야?" };
  assert.deepEqual(patchOpening(draft, scene.id, change).scenarios, [{ ...scene, ...change }, previous]);
  assert.deepEqual(patchOpening(draft, "deleted", change).scenarios, draft.scenarios);
});

test("호감도 시작 값과 조건은 저장·복원과 끄기 후에도 유지되며 채팅 상태창과 AI 지시에 반영된다", () => {
  for (const initial of [0, 30, 100]) {
    const draft = emptyDraft();
    const condition = "신뢰가 생기면 2 오른다.";
    const settings = patchAffinity(draft.chatSettings, { enabled: true, initial, condition });
    const off = patchAffinity(settings, { enabled: false });
    assert.equal(activeStatusWindow(off.statusWindow), null);
    const restored = draftFromUnknown({ ...draft, chatSettings: off });
    const on = patchAffinity(restored.chatSettings, { enabled: true });
    assert.deepEqual(readAffinity(on), { enabled: true, initial, condition });
    const status = activeStatusWindow(on.statusWindow);
    assert.ok(status);
    assert.deepEqual(initialStatusWindow(status), { affinity: String(initial), mood: "평온" });
    assert.ok(statusWindowRule(on.statusWindow).includes(condition));
    assert.equal(on.lorebookMax, draft.chatSettings.lorebookMax);
  }
});

test("고급 상태창·게임과 허용 범위 밖의 값은 간편 설정으로 덮어쓰지 않는다", () => {
  const settings = patchAffinity({}, { enabled: true });
  assert.ok(settings.statusWindow);
  const custom = { ...settings, statusWindow: { ...settings.statusWindow, title: "다른 상태창" } };
  const game = { game: emptyGame() };
  for (const current of [custom, game]) {
    assert.equal(readAffinity(current), null);
    assert.equal(patchAffinity(current, { enabled: true, initial: 70 }), current);
  }
  for (const initial of [NaN, 0.1, -1, 101]) assert.equal(patchAffinity(settings, { initial }), settings);
  assert.equal(patchAffinity(settings, { condition: "가".repeat(CONDITION_MAX + 1) }), settings);
});
