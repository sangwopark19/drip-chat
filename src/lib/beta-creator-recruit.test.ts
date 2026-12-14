import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBetaRecruitOpen } from "@/lib/beta-creator-recruit";

describe("클로즈베타 제작자 모집 마감 (isBetaRecruitOpen)", () => {
  it("12월 11일(금) 한국 시간 하루 끝까지 열려 있다", () => {
    assert.equal(isBetaRecruitOpen(new Date("2026-12-11T09:00:00+09:00")), true);
    assert.equal(isBetaRecruitOpen(new Date("2026-12-11T23:59:59+09:00")), true);
  });

  it("12월 12일 0시(한국 시간)부터 닫힌다", () => {
    assert.equal(isBetaRecruitOpen(new Date("2026-12-12T00:00:00+09:00")), false);
    // UTC로는 12월 11일 15시라 날짜만 보고 판단하면 틀린다.
    assert.equal(isBetaRecruitOpen(new Date("2026-12-11T15:00:00Z")), false);
  });
});
