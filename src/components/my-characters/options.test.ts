import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesTab, MY_CHARACTER_TABS, parseTab, workStatus } from "./options";

const work = (over: Partial<Parameters<typeof matchesTab>[0]> = {}) => ({ status: "published", visibility: "public", reviewStatus: "approved", isGame: false, ...over });

test("상태는 하나만 고르고 반려됨·심사 중·임시 저장이 공개 범위보다 앞선다", () => {
  assert.equal(workStatus(work({ reviewStatus: "rejected" })), "rejected");
  assert.equal(workStatus(work({ reviewStatus: "pending", visibility: "link" })), "review");
  assert.equal(workStatus(work({ status: "draft", reviewStatus: "pending" })), "draft");
  for (const visibility of ["public", "private", "link"]) assert.equal(workStatus(work({ visibility })), visibility);
});

test("작품은 상태 분류 하나에만 들어가고, 종류와 전체는 상태와 따로 센다", () => {
  const statusTabs = ["public", "review", "draft", "rejected", "private", "link"] as const;
  for (const item of [work(), work({ reviewStatus: "rejected" }), work({ reviewStatus: "pending" }), work({ status: "draft" }), work({ visibility: "private" }), work({ visibility: "link", isGame: true })]) {
    assert.equal(statusTabs.filter(tab => matchesTab(item, tab)).length, 1);
    assert.ok(matchesTab(item, "all"));
    assert.notEqual(matchesTab(item, "game"), matchesTab(item, "character"));
  }
});

test("이미 나간 ?tab= 주소를 모두 받고 모르는 값은 전체로 연다", () => {
  for (const tab of ["all", "character", "game", "public", "private", "link", "draft"]) assert.equal(parseTab(tab), tab);
  assert.equal(parseTab("none"), "all");
  // 휴대폰 첫 화면에 보여야 하는 분류가 줄의 앞에 온다.
  assert.deepEqual(MY_CHARACTER_TABS.slice(0, 4).map(t => t.value), ["all", "public", "review", "draft"]);
});
