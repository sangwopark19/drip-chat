import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { donationsHref, showsCreatorTools } from "@/lib/me-menu";

/*
 * 마이페이지 제작자 묶음은 만든 캐릭터·임시 저장·제작자 등급·플로린 중 하나라도 있을 때만 보인다.
 * 실행: pnpm test
 */

const none = { characters: 0, drafts: 0, grade: "none", stars: 0 };

describe("마이페이지 제작자 묶음", () => {
  test("캐릭터를 만든 적 없고 플로린도 없으면 보이지 않는다", () => {
    assert.equal(showsCreatorTools(none), false);
  });

  test("공개작이 없어 등급이 '미획득'이어도 캐릭터나 임시 저장이 있으면 보인다", () => {
    assert.equal(showsCreatorTools({ ...none, characters: 1 }), true);
    assert.equal(showsCreatorTools({ ...none, drafts: 1 }), true);
  });

  test("제작자 등급이 있으면 보인다 (공식 포함)", () => {
    assert.equal(showsCreatorTools({ ...none, grade: "sprout" }), true);
    assert.equal(showsCreatorTools({ ...none, grade: "official" }), true);
  });

  test("알 수 없는 등급 값은 미획득으로 본다", () => {
    assert.equal(showsCreatorTools({ ...none, grade: "" }), false);
  });

  test("친구 초대 보상 등으로 플로린만 있어도 교환·정산에 닿도록 보인다", () => {
    assert.equal(showsCreatorTools({ ...none, stars: 50 }), true);
  });

  test("후원 내역은 제작자에게 받은 후원, 그 밖에는 보낸 후원 탭으로 연다", () => {
    assert.equal(donationsHref(true), "/me/donations");
    assert.equal(donationsHref(false), "/me/donations?tab=sent");
  });
});
