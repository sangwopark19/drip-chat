import assert from "node:assert/strict";
import { test } from "node:test";
import { creationSteps } from "@/components/character-editor/creation-steps";
import { myCharactersHref, parseTab } from "@/components/my-characters/options";
import { creationHref, creationType, creationView, simpleSection } from "./creation";

test("제작 입구가 가리키는 유형과 등록 후 편집 모드를 구분한다", () => {
  for (const type of ["character", "game", "transfer"] as const) {
    const query = new URL(creationHref(type), "https://example.test").searchParams;
    assert.equal(creationType(query.get("type")), type);
    assert.equal(creationView(type, undefined), type === "transfer" ? "transfer" : "simple");
    assert.ok(creationSteps(type).length > 1);
  }
  for (const input of ["__proto__", "other", ["game"], undefined]) assert.equal(creationType(input), undefined);
  assert.equal(creationView(undefined, undefined), "advanced");
  assert.equal(creationView("game", "advanced"), "advanced");
  assert.equal(creationView(undefined, "simple", "other"), "simple");
  assert.equal(creationView("game", "simple", "asset"), "advanced");
  assert.equal(creationView(undefined, "simple", "profile"), "simple");
});

test("간편 모드에서 보이지 않는 오류는 해당 상세 탭으로 넘긴다", () => {
  assert.equal(simpleSection({ tab: "details", field: "game", message: "" }), "profile");
  assert.equal(simpleSection({ tab: "start", field: "firstMessage", message: "" }), "profile");
  assert.equal(simpleSection({ tab: "other", field: "category", message: "" }), "other");
  assert.equal(simpleSection({ tab: "other", field: "commandName", message: "" }), undefined);
  assert.equal(simpleSection({ tab: "asset", field: "emotion", message: "" }), undefined);
  assert.equal(simpleSection({ tab: "details", message: "" }), undefined);
});

test("게임 전용 안내와 내 작품 유형별 정렬 링크", () => {
  const game = creationSteps("game");
  assert.ok(game.some(s => s.target === "game-stats" && !s.simple && s.tab === "details"));
  assert.ok(!game.some(s => s.target === "simple-affinity"));
  assert.ok(creationSteps("character").some(s => s.target === "simple-affinity"));
  for (const tab of ["game", "character"] as const) {
    const query = new URL(myCharactersHref(tab, "chats"), "https://example.test").searchParams;
    assert.equal(parseTab(query.get("tab")), tab);
    assert.equal(query.get("sort"), "chats");
  }
});
