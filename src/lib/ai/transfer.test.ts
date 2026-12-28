import assert from "node:assert/strict";
import { test } from "node:test";
import { initialTransferChoices, reviewTransfer, transferPatch } from "@/lib/character-transfer";
import { AI_TRANSFER_LIMIT } from "@/lib/creation";
import { emptyDraft } from "@/lib/validation/character";
import { emptyGame } from "@/lib/validation/game";
import { ideaChanges } from "@/components/character-editor/simple-draft";
import { parseIdea, parseTransferAnswer, transferInput } from "./transfer";

test("한 줄 초안은 유형별 필수 내용이 모두 있어야 하고 직접 입력한 값은 유지한다", () => {
  const data = { name: "하윤", publicDescription: "공개 소개", systemPrompt: "비공개 관계", situation: "첫 장면", firstMessage: "대사" };
  assert.equal(transferInput.safeParse({ source: "가".repeat(601), idea: "game" }).success, false);
  assert.equal(parseIdea(JSON.stringify(data), "game"), null);
  assert.equal(parseIdea(JSON.stringify({ ...data, name: "" }), "character"), null);
  assert.deepEqual(parseIdea(JSON.stringify(data), "character"), data);
  const game = { ...emptyGame(), goal: "증거 수집", rules: "발견할 때마다 경험치 보상" };
  const answer = parseIdea(JSON.stringify({ ...data, chatSettings: { game } }), "game");
  assert.ok(answer);
  const draft = emptyDraft();
  draft.name = "제목 유지";
  draft.chatSettings.game = { ...emptyGame(), rules: "기존 규칙", xpPerLevel: 75 };
  const patch = ideaChanges(draft, answer, "game");
  assert.equal(patch.name, draft.name);
  assert.equal(patch.chatSettings?.game?.goal, game.goal);
  assert.equal(patch.chatSettings?.game?.xpPerLevel, 75);
  assert.equal(patch.chatSettings?.game?.rules, "기존 규칙");
  assert.deepEqual(ideaChanges(draft, answer, "character"), {});
});

test("AI 이식 원문은 글자 수와 형식을 검사하고 URL 요청으로 사용하지 않는다", () => {
  for (const source of ["", "  ", "https://example.test/file", "a\u0000b", "가".repeat(AI_TRANSFER_LIMIT + 1)]) {
    assert.equal(transferInput.safeParse({ source }).success, false);
  }
  assert.deepEqual(transferInput.parse({ source: "🌌 달을 찾는 항해", id: "id" }), { source: "🌌 달을 찾는 항해" });
});

test("AI 응답에서 초안에 허용된 항목만 미리 보고 공개할 항목을 직접 선택한다", () => {
  const game = emptyGame();
  const answer = { name: "열차", publicDescription: "막차", systemPrompt: "비밀 단서", chatSettings: { game } };
  const data = parseTransferAnswer("<think>검토</think>\n```json\n" + JSON.stringify({
    ...answer, visibility: "public", isAdult: true, isExclusive: true, images: ["https://example.test/secret"],
    chatSettings: { game, commands: [{ name: "임의 명령" }] },
  }) + "\n```");
  assert.deepEqual(data, answer);
  const draft = emptyDraft();
  const preview = reviewTransfer(JSON.stringify(data), draft, false, true);
  const checked = initialTransferChoices(preview.rows, true);
  const patch = transferPatch(draft, preview.rows.filter((_, i) => checked[i]), preview.recommendation.mode);
  assert.equal(patch.systemPrompt, "비밀 단서");
  assert.equal(checked[preview.rows.findIndex(row => row.key === "game")], false);
  assert.deepEqual(transferPatch(draft, preview.rows, "game").chatSettings?.game, game);
  assert.equal(patch.description, undefined);
  assert.equal(patch.name, undefined);
  assert.equal(patch.visibility, undefined);
});

test("외부·로컬 에셋 주소, 망가진 JSON과 범위 밖 수치를 적용하지 않는다", () => {
  for (const answer of [
    "{}", "{", "[]", '{"name":"a","firstMessage":123}',
    JSON.stringify({ publicDescription: "비공개 /files/u/test.png" }),
    JSON.stringify({ systemPrompt: "https://example.test/secret" }),
    JSON.stringify({ chatSettings: { game: { ...emptyGame(), xpPerLevel: 0 } } }),
  ]) assert.equal(parseTransferAnswer(answer), null);
});

test("게임 아이디어는 목표와 판정 규칙만 가져오고 임의의 수치와 추가 설정을 버린다", () => {
  const base = { name: "등대", publicDescription: "안개", systemPrompt: "비밀", situation: "섬", firstMessage: "안녕" };
  const game = { ...base, goal: "구조", rules: "경험치 25" };
  assert.deepEqual(parseIdea(JSON.stringify({ ...game, stats: "체력", visibility: "public" }), "game"), game);
  assert.deepEqual(parseIdea(JSON.stringify(game), "character"), base);
  assert.deepEqual(parseIdea(JSON.stringify({ ...base, chatSettings: { game: { ...game, items: [{}] } } }), "game"), game);
  for (const change of [{ goal: " " }, { rules: "https://example.test" }, { name: "/files/1" }, { rules: "가".repeat(1001) }]) {
    assert.equal(parseIdea(JSON.stringify({ ...game, ...change }), "game"), null);
  }
});

test("AI가 비공개 설정에서 유추한 태그는 제외하고 원문에 명시한 태그만 사용한다", () => {
  const answer = JSON.stringify({ name: "서점", tags: ["편지", "비밀", "첫사랑"] });
  assert.equal(parseTransferAnswer(answer, "이름: 서점\n비공개 설정: 편지와 첫사랑")?.tags, undefined);
  assert.deepEqual(parseTransferAnswer(answer, "이름: 서점\n태그: #일상, #서점\n비밀: 편지")?.tags, ["일상", "서점"]);
  assert.deepEqual(parseTransferAnswer(answer, '{"data":{"name":"서점","tags":["책방"]}}')?.tags, ["책방"]);
});

test("구조화된 카드와 비공개 묶음의 공개 항목은 AI가 재작성하지 않는다", () => {
  const answer = JSON.stringify({ name: "비밀 이름", publicDescription: "반전", systemPrompt: "비밀", firstMessage: "암호", tags: ["스포일러"] });
  for (const source of [
    '{"spec":"chara_card_v2","data":{"name":"서점","description":"반전","first_mes":"어서 와요"}}',
    "이름: 서점\n## 비공개 설정\n- 소개: 반전\n- 태그: 스포일러\n## 첫 대사\n어서 와요",
  ]) {
    const data = parseTransferAnswer(answer, source);
    assert.equal(data?.name, "서점");
    assert.equal(data?.firstMessage, "어서 와요");
    assert.equal(data?.publicDescription, undefined);
    assert.equal(data?.tags, undefined);
    assert.equal(data?.systemPrompt, "비밀");
  }
});
