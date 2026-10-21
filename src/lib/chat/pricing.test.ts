import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoImageCost, memoryLimitFor } from "@/lib/chat/pricing";
import { AUTO_IMAGE_DISCOUNT, FREE_MEMORY_LIMIT } from "@/lib/config";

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

describe("memoryLimitFor", () => {
  it("무료 모델은 기억 범위를 최근 20개까지만 쓴다 (출시 조건)", () => {
    assert.equal(FREE_MEMORY_LIMIT, 20);
    assert.equal(memoryLimitFor({ cost: 0 }, 40), 20);
    assert.equal(memoryLimitFor({ cost: 0 }, 80), 20);
    assert.equal(memoryLimitFor({ cost: 0 }, 12), 12);
  });

  it("유료 모델은 고른 기억 범위를 그대로 쓴다", () => {
    assert.equal(memoryLimitFor({ cost: 60 }, 80), 80);
  });
});
