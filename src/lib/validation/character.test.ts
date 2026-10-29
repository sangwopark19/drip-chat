import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canPreview, checkDraft, EDITOR_TABS, emptyDraft, publishRequirements, tabForPath } from "@/lib/validation/character";

describe("제작 단계 순서", () => {
  it("캐릭터 설정이 첫 단계이고, 프로필·시작 상황이 선택 단계보다 앞선다", () => {
    assert.deepEqual(EDITOR_TABS, ["settings", "profile", "scenarios", "assets", "lorebook", "publish"]);
  });

  it("이름·관계 장르 입력 오류는 캐릭터 설정 단계로, 소개·대표 이미지는 프로필로 보낸다", () => {
    assert.equal(tabForPath(["name"]), "settings");
    assert.equal(tabForPath(["pairing"]), "settings");
    assert.equal(tabForPath(["details", "gender"]), "settings");
    assert.equal(tabForPath(["description"]), "profile");
    assert.equal(tabForPath(["images", 0]), "profile");
    assert.equal(tabForPath(["images", 1]), "assets");
  });
});

describe("등록 필수 항목", () => {
  it("빈 초안은 단계 순서대로 빠진 항목을 알려 준다", () => {
    const problems = publishRequirements(emptyDraft());
    assert.deepEqual(
      problems.map((p) => p.tab),
      ["settings", "settings", "settings", "profile", "profile", "scenarios"],
    );
    // 등록하기는 첫 문제로 이동하므로 앞 단계의 빈칸부터 보여 준다
    const checked = checkDraft(emptyDraft(), { publish: true });
    assert.equal(checked.ok, false);
    if (!checked.ok) assert.equal(checked.tab, "settings");
  });

  it("앞 단계를 다 채우면 프로필의 대표 이미지로 이동한다", () => {
    const draft = { ...emptyDraft(), name: "홍사장", pairing: "hl" as const, systemPrompt: "x".repeat(20) };
    assert.deepEqual(publishRequirements(draft)[0], { tab: "profile", message: "대표 이미지를 등록하세요" });
  });
});

describe("채팅 테스트 시작 조건", () => {
  it("이름과 캐릭터 설정이나 상세 정보가 있으면 첫 대사 없이도 시작할 수 있다", () => {
    const base = emptyDraft();
    assert.equal(canPreview(base), false);
    assert.equal(canPreview({ ...base, name: "홍사장" }), false);
    assert.equal(canPreview({ ...base, name: "홍사장", systemPrompt: "카페 사장" }), true);
    assert.equal(canPreview({ ...base, name: "홍사장", details: { gender: "여성" } }), true);
    // 공백만 있는 값은 채운 것으로 보지 않는다
    assert.equal(canPreview({ ...base, name: "홍사장", systemPrompt: "  ", details: { age: " " } }), false);
    assert.equal(canPreview({ ...base, name: " ", systemPrompt: "카페 사장" }), false);
  });
});
