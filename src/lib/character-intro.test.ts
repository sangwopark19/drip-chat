import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { introSections, publicText } from "./character-intro";

/* 캐릭터 페이지 작품 소개. 실행: pnpm test */

describe("작품 소개 (introSections)", () => {
  it("소개 다음에 캐릭터 정보를 잇고, 빈 글은 뺀다", () => {
    assert.deepEqual(introSections(" 소개 ", " 정보 "), ["소개", "정보"]);
    assert.deepEqual(introSections("소개", undefined), ["소개"]);
    assert.deepEqual(introSections("", "정보"), ["정보"]);
    assert.deepEqual(introSections("  ", 3), []);
  });

  it("이름을 넘기면 소개와 캐릭터 정보의 이름 자리를 채운다", () => {
    assert.deepEqual(introSections("{{user}}를 기다리는 {{char}}", "{{char}}는 {{user}}의 전 연인", "윤하빈"), [
      "당신을 기다리는 윤하빈",
      "윤하빈은 당신의 전 연인",
    ]);
  });
});

describe("공개 소개 글 (publicText)", () => {
  it("{{user}}는 '당신'으로, {{char}}는 캐릭터 이름으로 바꾸고 뒤 조사를 맞춘다", () => {
    assert.equal(publicText("{{user}}가 들어서자 {{char}}가 웃는다.", "도재윤"), "당신이 들어서자 도재윤이 웃는다.");
    assert.equal(publicText("{{ User }}와 {{CHAR}}", "서하"), "당신과 서하");
  });

  it("대괄호 표기나 이름 자리가 없는 글은 그대로 둔다", () => {
    assert.equal(publicText("{{user}}님, 즐겁게 놀아 주세요. {{user}} 님과 함께", "윤하빈"), "당신, 즐겁게 놀아 주세요. 당신과 함께");
    assert.equal(publicText("[user] 미정", "윤하빈"), "[user] 미정");
    assert.equal(publicText("골목 끝 서점 주인", "윤하빈"), "골목 끝 서점 주인");
  });
});
