import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pairingBadges, pairingFilterOf, pairingFromTaxonomy, pairingsFor, personaGenderFor, resolvePairingFilter } from "@/lib/pairing";

describe("카테고리·해시태그로 관계 장르 계산", () => {
  it("BL 카테고리나 #BL 태그는 BL, #HL 태그는 HL, 둘 다면 BL·HL 모두다", () => {
    assert.equal(pairingFromTaxonomy("bl", []), "bl");
    assert.equal(pairingFromTaxonomy("romance", ["BL"]), "bl");
    assert.equal(pairingFromTaxonomy("romance", ["hl", "순애"]), "hl");
    assert.equal(pairingFromTaxonomy("bl", ["HL"]), "both");
    assert.equal(pairingFromTaxonomy(null, ["Bl", "Hl"]), "both");
  });

  it("BL·HL 표시가 없으면 커플링 없음이고, 태그 일부만 같은 것은 보지 않는다", () => {
    assert.equal(pairingFromTaxonomy("gl", []), "none");
    assert.equal(pairingFromTaxonomy(null, []), "none");
    assert.equal(pairingFromTaxonomy("romance", ["BL물", "HL로맨스"]), "none");
  });
});

describe("관계 장르 필터", () => {
  it("BL·HL 필터는 BL·HL 모두 캐릭터를 함께 보여 주고, 전체는 거르지 않는다", () => {
    assert.deepEqual(pairingsFor("bl"), ["bl", "both"]);
    assert.deepEqual(pairingsFor("hl"), ["hl", "both"]);
    assert.equal(pairingsFor("all"), null);
    assert.equal(pairingsFor(undefined), null);
    // 예전 추천 성향 값은 거르지 않는다
    assert.equal(pairingsFor("female"), null);
  });

  it("알 수 없는 값은 전체로 읽는다", () => {
    assert.equal(pairingFilterOf("bl"), "bl");
    assert.equal(pairingFilterOf("male"), "all");
    assert.equal(pairingFilterOf(null), "all");
  });

  it("쿠키에 고른 값이 계정 설정보다 앞서고, 쿠키가 없거나 예전 값이면 계정 설정을 따른다", () => {
    assert.equal(resolvePairingFilter("hl", "bl"), "hl");
    assert.equal(resolvePairingFilter(undefined, "bl"), "bl");
    assert.equal(resolvePairingFilter("female", "bl"), "bl");
    assert.equal(resolvePairingFilter(undefined, undefined), "all");
  });
});

describe("관계 장르 표시와 페르소나", () => {
  it("BL·HL 모두는 두 표시를 붙이고, 커플링 없음·미선택은 표시하지 않는다", () => {
    assert.deepEqual(pairingBadges("both"), ["BL", "HL"]);
    assert.deepEqual(pairingBadges("bl"), ["BL"]);
    assert.deepEqual(pairingBadges("none"), []);
    assert.deepEqual(pairingBadges(""), []);
  });

  it("BL은 남성, HL은 여성 페르소나로 시작하고, 나머지는 정하지 않는다", () => {
    assert.equal(personaGenderFor("bl"), "male");
    assert.equal(personaGenderFor("hl"), "female");
    assert.equal(personaGenderFor("both"), null);
    assert.equal(personaGenderFor("none"), null);
  });
});
