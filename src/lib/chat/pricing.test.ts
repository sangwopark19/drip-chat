import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  affordableOutputLevel,
  autoImageCost,
  lengthCharge,
  lengthUnitCost,
  maxLengthCharge,
  memoryLimitFor,
  messageCost,
} from "@/lib/chat/pricing";
import { AUTO_IMAGE_DISCOUNT, FREE_MEMORY_LIMIT, OUTPUT_LEVELS } from "@/lib/config";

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

describe("답변 길이 추가 차감", () => {
  it("넘친 본문 100자당 모델 가격의 5%를 반올림하고 1드립보다 적게 받지 않는다 (2026-10-27 결정)", () => {
    assert.deepEqual([60, 40, 50, 70, 100, 120, 240].map((cost) => lengthUnitCost(cost)), [3, 2, 3, 4, 5, 6, 12]);
    assert.deepEqual([10, 15].map((cost) => lengthUnitCost(cost)), [1, 1]);
  });

  it("무료 모델은 받지 않는다", () => {
    assert.equal(lengthUnitCost(0), 0);
    assert.deepEqual(lengthCharge({ modelCost: 0, outputLevel: 4, chars: 5000 }), { units: 0, drips: 0 });
    assert.equal(maxLengthCharge(0, 4), 0);
  });

  it("'짧게'·'보통'은 모델이 길게 써도 기본만 받는다", () => {
    for (const outputLevel of [1, 2]) {
      assert.deepEqual(lengthCharge({ modelCost: 60, outputLevel, chars: 3750 }), { units: 0, drips: 0 });
      assert.equal(maxLengthCharge(60, outputLevel), 0);
    }
  });

  it("'길게'·'아주 길게'는 1,500자를 넘은 본문을 다 채운 100자마다 받는다", () => {
    const flash = (chars: number, outputLevel = 3) => lengthCharge({ modelCost: 60, outputLevel, chars });
    assert.deepEqual(flash(1500), { units: 0, drips: 0 });
    assert.deepEqual(flash(1599), { units: 0, drips: 0 });
    assert.deepEqual(flash(1600), { units: 1, drips: 3 });
    // 2026-10-26 실측 평균: Flash '길게' 3,360자, Opus '아주 길게' 3,917자
    assert.deepEqual(flash(3360), { units: 18, drips: 54 });
    assert.deepEqual(lengthCharge({ modelCost: 240, outputLevel: 4, chars: 3917 }), { units: 24, drips: 288 });
  });

  it("단계 상한(목표의 1.2배)까지만 세서 보내기 전 '최대'를 넘지 않는다", () => {
    assert.deepEqual(OUTPUT_LEVELS.map((l) => l.billedChars), [0, 0, 3600, 6000]);
    assert.equal(lengthCharge({ modelCost: 60, outputLevel: 3, chars: 7000 }).drips, maxLengthCharge(60, 3));
    assert.equal(lengthCharge({ modelCost: 60, outputLevel: 4, chars: 9000 }).drips, maxLengthCharge(60, 4));
    assert.deepEqual([maxLengthCharge(60, 3), maxLengthCharge(60, 4)], [63, 135]);
    assert.deepEqual([maxLengthCharge(240, 3), maxLengthCharge(240, 4)], [252, 540]);
  });

  it("출력 상한·제한 시간에 잘린 답변은 받지 않는다", () => {
    assert.deepEqual(lengthCharge({ modelCost: 60, outputLevel: 4, chars: 5000, truncated: true }), { units: 0, drips: 0 });
  });

  it("잔액이 '최대'에 못 미치면 받을 수 있는 가장 긴 단계로 낮춘다", () => {
    assert.equal(affordableOutputLevel(60, 4, 135), 4);
    assert.equal(affordableOutputLevel(60, 4, 134), 3);
    assert.equal(affordableOutputLevel(60, 4, 63), 3);
    assert.equal(affordableOutputLevel(60, 4, 62), 2);
    assert.equal(affordableOutputLevel(60, 3, 0), 2);
    // 기본도 못 내면(음수) 차감에서 거절되므로 '보통'으로만 낮춘다.
    assert.equal(affordableOutputLevel(60, 4, -10), 2);
    assert.equal(affordableOutputLevel(60, 1, 0), 1);
    assert.equal(affordableOutputLevel(0, 4, 0), 4);
  });

  it("보내기 전에는 기본 몫만 받고, 답변 길이는 '최대'로 따로 알려 준다", () => {
    const price = messageCost({ model: { cost: 60, tier: "standard" }, outputLevel: 3, unlimitedPass: false, noteExtended: true, memoryChunks: 0 });
    assert.deepEqual([price.base, price.note, price.total, price.lengthMax, price.lengthUnit], [60, 5, 65, 63, 3]);
  });

  it("무제한 이용권으로 기본 차감이 면제돼도 답변 길이는 정가 기준으로 붙는다", () => {
    const price = messageCost({ model: { cost: 60, tier: "standard" }, outputLevel: 4, unlimitedPass: true, noteExtended: false, memoryChunks: 0 });
    assert.deepEqual([price.base, price.total, price.lengthMax], [0, 0, 135]);
  });
});
