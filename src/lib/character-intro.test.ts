import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardBlurb, cardLine, characterCoverUrl, introSections, publicText, trimDecor } from "./character-intro";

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

describe("작품 카드의 한 줄 (cardLine)", () => {
  const line = (tagline: string, description = "") => cardLine({ name: "도재윤", tagline, description });

  it("한 줄 소개는 양끝의 그림과 구분선만 떼고 그대로 쓴다", () => {
    assert.equal(line("✨ {{user}}만 모르는 {{char}}의 비밀 ♡"), "당신만 모르는 도재윤의 비밀");
    assert.equal(line("━━━ 6년 만의 재회 ━━━", "소개"), "6년 만의 재회");
    assert.equal(line("좋아해♡ 라고 말했다", "소개"), "좋아해♡ 라고 말했다");
    assert.equal(line("…왜 이제 왔어?"), "…왜 이제 왔어?");
  });

  it("한 줄 소개가 비었거나 꾸밈뿐이면 소개의 읽을 수 있는 첫 줄을 쓴다", () => {
    assert.equal(line("", "✦•┈┈┈┈•✦\n#BL #현대\n**이름: 도재윤**\n나이 : 29\n[ 세계관 ]\n🌙 6년 전 비행기에 나타나지 않은 첫사랑.\n둘째 줄"), "6년 전 비행기에 나타나지 않은 첫사랑.");
    assert.equal(line("🔥🔥", "밤 12:30에만 문을 여는 탐정 사무소."), "밤 12:30에만 문을 여는 탐정 사무소.");
    assert.equal(line("", "![표지](https://a.b/c.png)\n# 비 오는 새벽, 병원 문이 열렸다"), "비 오는 새벽, 병원 문이 열렸다");
  });

  it("대사로 시작하는 소개는 대사만 보인다", () => {
    assert.equal(line("", "'꿰매 주면 조용히 갈게요, 선생님.' 비 오는 새벽, 문을 두드린 여자."), "“꿰매 주면 조용히 갈게요, 선생님.”");
    assert.equal(line("", "'루멘' 데뷔 4년 차 보이그룹의 리더."), "'루멘' 데뷔 4년 차 보이그룹의 리더.");
  });

  it("읽을 글이 없으면 비우고, 결과를 다시 넣어도 바뀌지 않는다", () => {
    assert.equal(line("", "♥♥♥\n———\n이름: 도재윤"), "");
    for (const text of ["'꿰매 주면 조용히 갈게요.' 새벽.", "🌙 6년 전 비행기에 나타나지 않은 첫사랑.", "가".repeat(400)]) {
      const once = line("", text);
      assert.equal(line(once), once);
      assert.ok(once.length <= 120);
    }
  });
});

describe("앞뒤 꾸밈 줄 거르기 (trimDecor)", () => {
  it("글 앞뒤의 그림·구분선 줄만 빼고 글 사이의 꾸밈과 줄바꿈은 남긴다", () => {
    assert.equal(trimDecor("🌙✨🌙\n━━━━━━\n\n첫 문단 🌹\n\n───\n둘째 문단\n🥀🥀\n====="), "첫 문단 🌹\n\n───\n둘째 문단");
  });
  it("대사와 말줄임표로 시작하거나 끝나는 글은 그대로 둔다", () => {
    assert.equal(trimDecor("“왜 멈추지?”\n…"), "“왜 멈추지?”\n…");
  });
  it("꾸밈만 있는 글은 비우고, 저장용 문단은 건드리지 않는다", () => {
    assert.equal(trimDecor("✨\n---"), "");
    assert.deepEqual(introSections("✨\n소개\n---", ""), ["✨\n소개\n---"]);
    assert.deepEqual(introSections("✨\n{{char}} 소개\n---", "✨", "윤하빈"), ["윤하빈 소개"]);
  });
});
