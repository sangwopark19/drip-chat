import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoImageCost, lengthSurcharge, memoryLimitFor, messageCost } from "@/lib/chat/pricing";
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

describe("lengthSurcharge", () => {
  it("'짧게'·'보통'은 추가 차감이 없다", () => {
    for (const cost of [10, 60, 250]) {
      assert.equal(lengthSurcharge(cost, 1), 0);
      assert.equal(lengthSurcharge(cost, 2), 0);
    }
  });

  it("'길게'·'아주 길게'는 모델 가격의 25%·50%를 10드립 단위로 반올림한다", () => {
    assert.equal(lengthSurcharge(60, 3), 20);
    assert.equal(lengthSurcharge(60, 4), 30);
    assert.equal(lengthSurcharge(250, 3), 60);
    assert.equal(lengthSurcharge(250, 4), 130);
    assert.equal(lengthSurcharge(150, 3), 40);
  });

  it("싼 모델도 최소 +10·+20드립을 받는다", () => {
    for (const cost of [10, 20]) {
      assert.equal(lengthSurcharge(cost, 3), 10);
      assert.equal(lengthSurcharge(cost, 4), 20);
    }
  });

  it("무료 모델은 받지 않는다", () => {
    assert.equal(lengthSurcharge(0, 4), 0);
  });

  it("무제한 이용권으로 기본 차감이 면제돼도 정가 기준으로 붙는다", () => {
    const price = messageCost({ model: { cost: 60, tier: "standard" }, outputLevel: 4, unlimitedPass: true, noteExtended: false, memoryChunks: 0 });
    assert.deepEqual([price.base, price.surcharge, price.total], [0, 30, 30]);
  });
});
