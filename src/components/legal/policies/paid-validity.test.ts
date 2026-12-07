import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PAID_POINT_VALID_YEARS } from "@/lib/config";
import { legacyPaidPointExpiry, legacyPaidPointNote, paidPointValidity } from "./paid-validity";

/*
 * 결제 화면 유효기간 문구 테스트 (이용약관 부칙의 경과 규정과 같아야 한다).
 * 실행: pnpm test
 */

const EFFECTIVE = "2027-01-15";

describe("유료 크라운 유효기간 안내", () => {
  test("시행일 전 충전분은 시행일에 충전한 것으로 보고 끝나는 날을 계산한다", () => {
    assert.equal(legacyPaidPointExpiry(EFFECTIVE), `${2027 + PAID_POINT_VALID_YEARS}-01-15`);
  });

  test("시행일 전에는 충전한 날이 아니라 정해진 날짜까지라고 안내한다", () => {
    const v = paidPointValidity("2026-12-07", EFFECTIVE);
    assert.equal(v.long, `${2027 + PAID_POINT_VALID_YEARS}년 1월 15일까지`);
    assert.equal(v.short, v.long);
    assert.equal(paidPointValidity("2027-01-14", EFFECTIVE).long, v.long);
  });

  test("시행일부터는 충전한 날부터 계산한다", () => {
    for (const today of [EFFECTIVE, "2027-01-16", "2028-03-01"]) {
      const v = paidPointValidity(today, EFFECTIVE);
      assert.equal(v.long, `충전한 날부터 ${PAID_POINT_VALID_YEARS}년 동안`);
      assert.equal(v.short, `충전일부터 ${PAID_POINT_VALID_YEARS}년`);
    }
  });

  test("경과 규정 안내에는 시행일과 끝나는 날이 함께 들어간다", () => {
    const note = legacyPaidPointNote("크라운", EFFECTIVE);
    assert.match(note, /2027년 1월 15일 전에 충전한 크라운은 2027년 1월 15일에 충전한 것으로 보고/);
    assert.match(note, new RegExp(`유효기간은 ${2027 + PAID_POINT_VALID_YEARS}년 1월 15일까지`));
  });
});
