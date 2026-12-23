import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoImageCost, memoryLimitFor, messageCost, replyTokens } from "@/lib/chat/pricing";
import { AUTO_IMAGE_DISCOUNT, FREE_MEMORY_LIMIT, OUTPUT_MULTIPLIERS, THINKING_EFFORTS } from "@/lib/config";
import { chatOutputSettings, lengthPrice, thinkingPrice } from "@/lib/model-output";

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

/** Gemini 3.8 Flash·Claude Opus 5.5는 생각 미지원, DeepSeek V4 Pro는 생각 지원 */
const flash = { id: "gemini-3-8-flash", cost: 60, supportsReasoning: true };
const pro = { id: "deepseek-v4-pro", cost: 50, supportsReasoning: true };
const opus = { id: "claude-opus-5-5", cost: 240, supportsReasoning: true };
const terra = { id: "openai-gpt-61-terra", cost: 35, supportsReasoning: true };
const luna = { id: "openai-gpt-6-luna", cost: 10, supportsReasoning: true };
const free = { id: "deepseek-v4-flash", cost: 0, supportsReasoning: true };

const lengths = (model: { id: string; cost: number }) => OUTPUT_MULTIPLIERS.map((m) => lengthPrice(model, m));

describe("길이 고정가", () => {
  it("1배까지는 0이고, 늘린 1배마다 Gemini·GPT는 모델 가격의 40%, 그 밖은 25%, 2배에서 멈추는 모델은 10%다", () => {
    //                                0.5 0.75 1 1.25 1.5  2   3    4
    assert.deepEqual(lengths(flash), [0, 0, 0, 6, 12, 24, 48, 72]);
    assert.deepEqual(lengths({ ...flash, cost: 50 }), [0, 0, 0, 5, 10, 20, 40, 60]);
    assert.deepEqual(lengths(terra), [0, 0, 0, 4, 7, 14, 28, 42]);
    assert.deepEqual(lengths(opus), [0, 0, 0, 15, 30, 60, 120, 180]);
    assert.deepEqual(lengths({ id: "claude-sonnet-5-5", cost: 100 }), [0, 0, 0, 6, 13, 25, 50, 75]);
    // Helium은 2배를 넘으면 더 길어지지 않아 10%만 더한다
    assert.deepEqual(lengths({ id: "gemini-helium", cost: 70 }), [0, 0, 0, 2, 4, 7, 14, 21]);
  });

  it("값이 싼 모델도 1보다 적게 받지 않고, 무료 모델은 받지 않는다", () => {
    assert.deepEqual(lengths(luna), [0, 0, 0, 1, 2, 4, 8, 12]);
    assert.equal(lengthPrice({ id: "gemini-x", cost: 1 }, 1.25), 1);
    assert.deepEqual(lengths(free), [0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("전에 답변 뒤에 받던 평균 추가 차감(2026-10-30 실측, docs/ARCHITECTURE.md)보다 비싸지 않다", () => {
    const measured = [
      [flash, { 1.25: 15, 1.5: 26, 2: 49, 3: 81, 4: 108 }],
      [opus, { 2: 94, 4: 333 }],
      [{ id: "claude-sonnet-5-5", cost: 120 }, { 2: 43, 4: 91 }],
      [{ id: "openai-gpt-6-sol", cost: 70 }, { 2: 43, 4: 117 }],
      [luna, { 4: 18 }],
    ] as const;
    for (const [model, averages] of measured) {
      for (const [multiplier, average] of Object.entries(averages)) {
        const price = lengthPrice(model, Number(multiplier));
        assert.ok(price <= average, `${model.id} ${multiplier}배 ${price} <= ${average}`);
      }
    }
  });
});

describe("생각 고정가", () => {
  it("생각을 지원하는 모델에서 보통 10%·깊음 20%, 빠름은 0이다", () => {
    assert.deepEqual(THINKING_EFFORTS.map((t) => thinkingPrice(pro, t.value)), [0, 5, 10]);
    assert.equal(thinkingPrice({ ...pro, cost: 3 }, "mid"), 1);
  });

  it("Claude·GPT, 생각 수준대로 생각하지 않는 모델, 추론 미지원·무료 모델은 단계와 관계없이 0이다", () => {
    const uncontrolled = ["gemini-3-8-flash", "gemini-4-argon", "gemini-4-carbon", "gemini-4-hydrogen", "gemini-helium", "qwen-3-7-plus", "kimi-k2-6"];
    const unsupported = [opus, terra, luna, free, { ...pro, supportsReasoning: false }, ...uncontrolled.map((id) => ({ id, cost: 100, supportsReasoning: true }))];
    for (const model of unsupported) assert.equal(thinkingPrice(model, "high"), 0, model.id);
  });
});

describe("토큰 수", () => {
  it("모델 사용량이 있으면 본문 = 출력 − 추론이다", () => {
    assert.deepEqual(replyTokens("gemini-3-8-flash", 3000, { outputTokens: 2000, reasoningTokens: 500 }), {
      outputTokens: 1500,
      reasoningTokens: 500,
      estimated: false,
    });
  });

  it("사용량의 본문 토큰은 본문 글자 수 추정 + 상태 태그를 넘겨 세지 않는다 (추론을 0으로 보고하는 숨은 출력)", () => {
    // Opus 1,000자 × 1.1 = 1,100 + 상태 태그 100 = 1,200까지만 센다.
    assert.deepEqual(replyTokens("claude-opus-5-5", 1000, { outputTokens: 1700, reasoningTokens: 0 }), {
      outputTokens: 1200,
      reasoningTokens: 0,
      estimated: false,
    });
  });

  it("사용량이 없으면(사용자가 멈춤) 본문 글자 수 × 글자당 토큰으로 올림해 추정하고 추론은 0이다", () => {
    assert.deepEqual(replyTokens("gemini-3-8-flash", 3001), { outputTokens: 1951, reasoningTokens: 0, estimated: true });
    assert.deepEqual(replyTokens("claude-opus-5-5", 1000), { outputTokens: 1100, reasoningTokens: 0, estimated: true });
  });
});

describe("메시지 1회 차감액", () => {
  const plain = { unlimitedPass: false, noteExtended: false, memoryChunks: 0 };

  it("모델 + 길이 + 생각 + 유저노트 + 세부기억을 모두 더한 값 하나다", () => {
    assert.deepEqual(messageCost({ model: { ...pro, tier: "standard" }, multiplier: 2, thinking: "mid", unlimitedPass: false, noteExtended: true, memoryChunks: 12 }), {
      base: 50, length: 13, thinking: 5, note: 5, memory: 20, total: 93, coveredByPass: false, freeReply: false,
    });
    assert.equal(messageCost({ model: { ...flash, tier: "standard" }, multiplier: 1, thinking: "high", ...plain }).total, 60);
    assert.equal(messageCost({ model: { ...opus, tier: "premium" }, multiplier: 4, thinking: "high", ...plain }).total, 420);
  });

  it("무제한 이용권은 스탠다드 기본만 없애고 길이는 정가 기준으로 붙는다", () => {
    const pass = { ...plain, unlimitedPass: true };
    const covered = messageCost({ model: { ...flash, tier: "standard" }, multiplier: 4, thinking: "low", ...pass });
    assert.deepEqual([covered.base, covered.length, covered.total, covered.coveredByPass], [0, 72, 72, true]);
    assert.equal(messageCost({ model: { ...opus, tier: "premium" }, multiplier: 1, thinking: "low", ...pass }).total, 240);
  });

  it("세부기억은 5조각까지 무료이고 5조각마다 10씩 늘어난다", () => {
    const memory = (memoryChunks: number) => messageCost({ model: { ...flash, tier: "standard" }, multiplier: 1, thinking: "low", ...plain, memoryChunks }).memory;
    assert.deepEqual([0, 5, 6, 10, 11, 20].map(memory), [0, 0, 10, 10, 20, 30]);
  });
});

describe("이번 답변의 출력량·생각", () => {
  const modelConfig = {
    mode: "individual" as const,
    outputLevel: 2,
    thinkingLevel: "mid",
    models: [{ model: "claude-opus-5-5", outputLevel: 3, thinkingLevel: "low" }],
  };

  it("사용자가 고른 값 → 캐릭터 권장 최대 출력량(개별 → 일괄) → 기본 1x·빠름 순이다", () => {
    assert.deepEqual(chatOutputSettings({ model: flash, settings: { modelConfig }, requested: { multiplier: 4, thinking: "high" } }), {
      multiplier: 4,
      thinking: "high",
    });
    assert.deepEqual(chatOutputSettings({ model: flash, settings: { modelConfig }, requested: { thinking: "low" } }), { multiplier: 2, thinking: "low" });
    assert.deepEqual(chatOutputSettings({ model: opus, settings: { modelConfig } }), { multiplier: 3, thinking: "low" });
    assert.deepEqual(chatOutputSettings({ model: flash, settings: {} }), { multiplier: 1, thinking: "low" });
  });

  it("이전 캐릭터의 답변 길이·생각 수준을 옮긴다 (짧게·보통 1x, 길게 2x, 아주 길게 3x)", () => {
    const legacy = (outputLevel?: number, thinkingLevel?: string) => chatOutputSettings({ model: flash, settings: { outputLevel, thinkingLevel } });
    assert.deepEqual([1, 2, 3, 4].map((level) => legacy(level).multiplier), [1, 1, 2, 3]);
    assert.deepEqual(["none", "low", "medium", "high"].map((level) => legacy(undefined, level).thinking), ["low", "low", "mid", "high"]);
    // 권장 최대 출력량을 새로 정했으면 이전 값은 보지 않는다.
    assert.deepEqual(chatOutputSettings({ model: flash, settings: { modelConfig, outputLevel: 4 } }), { multiplier: 2, thinking: "mid" });
  });

  it("무료 모델은 고른 값과 관계없이 1x·빠름이다", () => {
    assert.deepEqual(chatOutputSettings({ model: free, settings: { modelConfig }, requested: { multiplier: 4, thinking: "high" } }), {
      multiplier: 1,
      thinking: "low",
    });
  });
});

it("짧은 출력은 명시적으로 고른 경우만 적용하고 값은 1배와 같다. 무료 모델은 1배로 고정한다", () => {
  const input = { model: { ...pro, tier: "standard" }, unlimitedPass: false, noteExtended: true, memoryChunks: 12, thinking: "mid" as const };
  for (const multiplier of [0.5, 0.75] as const) {
    const settings = { modelConfig: { mode: "bulk" as const, outputLevel: multiplier, thinkingLevel: "low", models: [] } };
    assert.equal(chatOutputSettings({ model: flash, settings }).multiplier, multiplier);
    assert.equal(chatOutputSettings({ model: flash, settings, requested: { multiplier: 1 } }).multiplier, 1);
    assert.equal(chatOutputSettings({ model: free, settings, requested: { multiplier } }).multiplier, 1);
    assert.deepEqual(messageCost({ ...input, multiplier }), messageCost({ ...input, multiplier: 1 }));
  }
});
