import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoImageCost } from "@/lib/chat/pricing";
import { AUTO_IMAGE_DISCOUNT } from "@/lib/config";

describe("autoImageCost", () => {
  it("참조 편집 정가 230드립을 자동 생성 190드립으로 만든다 (2026-10 가격 인상안)", () => {
    assert.equal(autoImageCost(230), 190);
  });

  it("화면에는 17% 할인으로 보인다", () => {
    assert.equal(Math.round(AUTO_IMAGE_DISCOUNT * 100), 17);
  });

  it("다른 장면 이미지 정가에도 같은 할인율을 반올림해 쓴다", () => {
    assert.equal(autoImageCost(130), 107);
    assert.equal(autoImageCost(35), 29);
    assert.equal(autoImageCost(0), 0);
  });
});
