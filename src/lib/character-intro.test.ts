import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { introSections } from "./character-intro";

/* 캐릭터 페이지 작품 소개. 실행: pnpm test */

describe("작품 소개 (introSections)", () => {
  it("소개 다음에 캐릭터 정보를 잇고, 빈 글은 뺀다", () => {
    assert.deepEqual(introSections(" 소개 ", " 정보 "), ["소개", "정보"]);
    assert.deepEqual(introSections("소개", undefined), ["소개"]);
    assert.deepEqual(introSections("", "정보"), ["정보"]);
    assert.deepEqual(introSections("  ", 3), []);
  });
});
