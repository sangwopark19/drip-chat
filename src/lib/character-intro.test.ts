import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardBlurb, characterCoverUrl, introSections, publicText } from "./character-intro";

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

describe("목록 카드 글·표지 (cardBlurb·characterCoverUrl)", () => {
  it("한 줄 소개가 있으면 그것을, 없거나 빈칸뿐이면 캐릭터 소개를 이름 자리를 채워 보인다", () => {
    assert.equal(cardBlurb({ name: "도재윤", description: "{{user}}의 소꿉친구", tagline: "{{char}}가 고백했다" }), "도재윤이 고백했다");
    assert.equal(cardBlurb({ name: "도재윤", description: "{{user}}의 소꿉친구", tagline: "  " }), "당신의 소꿉친구");
    assert.equal(cardBlurb({ name: "도재윤", description: "소개" }), "소개");
  });

  it("표지는 썸네일, 없으면 비공개 에셋을 건너뛴 첫 이미지다", () => {
    const images = [
      { url: "/files/hidden.png", hidden: true },
      { url: "/files/face.png" },
    ];
    assert.equal(characterCoverUrl({ coverImage: "/files/cover.png", images }), "/files/cover.png");
    assert.equal(characterCoverUrl({ coverImage: images[0].url, images }), "/files/face.png");
    assert.equal(characterCoverUrl({ coverImage: "", images }), "/files/face.png");
    assert.equal(characterCoverUrl({ images: [] }), null);
  });
});
