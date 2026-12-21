import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PAIRING_BADGE_HREF,
  PAIRINGS,
  pairingBadges,
  pairingFilterOf,
  pairingFromTaxonomy,
  pairingPreferenceOf,
  pairingsFor,
  personaGenderFor,
  resolvePairingFilter,
  shouldAskPairing,
  tagsForPairing,
} from "@/lib/pairing";

describe("카테고리·해시태그로 관계 장르 계산", () => {
  it("BL 카테고리나 #BL 태그는 BL, #HL 태그는 HL, 둘 다면 BL·HL 모두다", () => {
    assert.equal(pairingFromTaxonomy("bl", []), "bl");
    assert.equal(pairingFromTaxonomy("romance", ["BL"]), "bl");
    assert.equal(pairingFromTaxonomy("romance", ["hl", "순애"]), "hl");
    assert.equal(pairingFromTaxonomy("bl", ["HL"]), "both");
    assert.equal(pairingFromTaxonomy(null, ["Bl", "Hl"]), "both");
  });

  it("BL·HL 표시 없이 GL 카테고리나 #GL 태그만 있으면 GL이다", () => {
    assert.equal(pairingFromTaxonomy("gl", []), "gl");
    assert.equal(pairingFromTaxonomy("romance", ["Gl", "순애"]), "gl");
    assert.equal(pairingFromTaxonomy(null, ["GL"]), "gl");
  });

  it("GL 표시가 BL·HL 표시와 함께 있으면 BL·HL 규칙을 따른다", () => {
    // 다른 플랫폼에서 #GL을 'GL로도 즐길 수 있다'는 겸용 표지로 #HL과 함께 다는 경우
    assert.equal(pairingFromTaxonomy("romance", ["GL", "HL"]), "hl");
    assert.equal(pairingFromTaxonomy("gl", ["BL"]), "bl");
    assert.equal(pairingFromTaxonomy("bl", ["GL", "HL"]), "both");
  });

  it("표시가 없으면 커플링 없음이고, 태그 일부만 같은 것은 보지 않는다", () => {
    assert.equal(pairingFromTaxonomy(null, []), "none");
    assert.equal(pairingFromTaxonomy("romance", ["BL물", "HL로맨스", "GL물", "백합"]), "none");
  });
});

describe("관계 장르 필터", () => {
  it("처음에만 취향을 묻고, 둘 다(전체)와 기존 GL 선택도 기억한다", () => {
    assert.equal(shouldAskPairing(undefined, undefined), true);
    assert.equal(shouldAskPairing(undefined, "all"), true);
    assert.equal(shouldAskPairing("invalid", "all"), true);
    for (const value of ["bl", "hl", "gl", "all"]) {
      assert.equal(shouldAskPairing(value, undefined), false);
    }
    for (const preferred of ["bl", "hl", "gl"]) {
      assert.equal(shouldAskPairing(undefined, preferred), false);
    }
  });

  it("BL·HL 필터는 BL·HL 모두 캐릭터를 함께 보여 주고, 전체는 거르지 않는다", () => {
    assert.deepEqual(pairingsFor("bl"), ["bl", "both"]);
    assert.deepEqual(pairingsFor("hl"), ["hl", "both"]);
    assert.equal(pairingsFor("all"), null);
    assert.equal(pairingsFor(undefined), null);
    // 예전 추천 성향 값은 거르지 않는다
    assert.equal(pairingsFor("female"), null);
  });

  it("GL 필터는 GL 캐릭터만 보여 준다 (BL·HL 모두 캐릭터는 남성 캐릭터라 넣지 않는다)", () => {
    assert.deepEqual(pairingsFor("gl"), ["gl"]);
  });

  it("알 수 없는 값은 전체로 읽는다", () => {
    assert.equal(pairingFilterOf("bl"), "bl");
    assert.equal(pairingFilterOf("gl"), "gl");
    assert.equal(pairingFilterOf("male"), "all");
    assert.equal(pairingFilterOf(null), "all");
  });

  it("쿠키에 고른 값이 계정 설정보다 앞서고, 쿠키가 없거나 예전 값이면 계정 설정을 따른다", () => {
    assert.equal(resolvePairingFilter("hl", "bl"), "hl");
    assert.equal(resolvePairingFilter("gl", "all"), "gl");
    assert.equal(resolvePairingFilter(undefined, "bl"), "bl");
    assert.equal(resolvePairingFilter("female", "bl"), "bl");
    assert.equal(resolvePairingFilter(undefined, undefined), "all");
  });
});

describe("홈·추천의 관계 장르 선호", () => {
  it("고른 장르를 먼저 보여 주고, 커플링 표시가 없는 작품은 빼지 않는다", () => {
    for (const filter of ["bl", "hl", "gl"] as const) {
      const pref = pairingPreferenceOf(filter)!;
      assert.ok(!pref.excluded.includes("none"), `${filter}: 커플링 없음은 보인다`);
      // 탐색 탭 필터에 보이는 장르는 선호에서도 먼저 보인다
      assert.deepEqual(pref.preferred, pairingsFor(filter));
      // 모든 관계 장르는 먼저 보이거나, 뒤에 보이거나(none), 빠지거나 셋 중 하나다
      for (const p of PAIRINGS) {
        const placed = [pref.preferred.includes(p), pref.excluded.includes(p)].filter(Boolean).length;
        assert.ok(placed <= 1, `${filter}: ${p}는 한 곳에만 있다`);
      }
    }
  });

  it("다른 커플링이 분명한 작품은 뺀다 (GL은 BL·HL 모두도 뺀다)", () => {
    assert.deepEqual(pairingPreferenceOf("bl")!.excluded, ["hl", "gl"]);
    assert.deepEqual(pairingPreferenceOf("hl")!.excluded, ["bl", "gl"]);
    assert.deepEqual(pairingPreferenceOf("gl")!.excluded, ["bl", "hl", "both"]);
  });

  it("전체·모르는 값은 거르지도 순서를 바꾸지도 않는다", () => {
    assert.equal(pairingPreferenceOf("all"), null);
    assert.equal(pairingPreferenceOf(undefined), null);
    assert.equal(pairingPreferenceOf("female"), null);
  });
});

describe("관계 장르 표시와 페르소나", () => {
  it("BL·HL 모두는 두 표시를 붙이고, 커플링 없음·미선택은 표시하지 않는다", () => {
    assert.deepEqual(pairingBadges("both"), ["BL", "HL"]);
    assert.deepEqual(pairingBadges("bl"), ["BL"]);
    assert.deepEqual(pairingBadges("gl"), ["GL"]);
    assert.equal(PAIRING_BADGE_HREF.GL, "/gl");
    assert.deepEqual(pairingBadges("none"), []);
    assert.deepEqual(pairingBadges(""), []);
  });

  it("BL은 남성, HL·GL은 여성 페르소나로 시작하고, 나머지는 정하지 않는다", () => {
    assert.equal(personaGenderFor("bl"), "male");
    assert.equal(personaGenderFor("hl"), "female");
    assert.equal(personaGenderFor("gl"), "female");
    assert.equal(personaGenderFor("both"), null);
    assert.equal(personaGenderFor("none"), null);
  });
});

describe("제작자가 고른 관계 장르", () => {
  it("기존 카테고리와 무관한 소재 태그는 그대로 두고 장르 태그만 바꾼다", () => {
    const before = ["재회", "bL", "bl물", "GL", "hf"];
    for (const next of PAIRINGS) {
      const after = tagsForPairing("romance", before, next)!;
      assert.equal(pairingFromTaxonomy("romance", after), next);
      assert.deepEqual(after.slice(0, 3), ["재회", "bl물", "hf"]);
    }
    assert.deepEqual(before, ["재회", "bL", "bl물", "GL", "hf"]);
  });

  it("카테고리를 바꿔야 하는 경우 억지로 다른 태그를 붙이지 않는다", () => {
    assert.equal(tagsForPairing("gl", [], "none"), null);
    assert.equal(tagsForPairing("bl", ["순애"], "gl"), null);
    assert.deepEqual(tagsForPairing("gl", ["순애", "HL"], "gl"), ["순애"]);
    assert.deepEqual(tagsForPairing("bl", ["순애"], "both"), ["순애", "HL"]);
    assert.deepEqual(tagsForPairing("rofan", ["BL", "HL"], "none"), []);
  });
});
