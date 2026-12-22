import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  affordableOutput,
  autoImageCost,
  memoryLimitFor,
  messageCost,
  replyExtraCharge,
  replyExtraMax,
  replyTokens,
} from "@/lib/chat/pricing";
import { AUTO_IMAGE_DISCOUNT, FREE_MEMORY_LIMIT } from "@/lib/config";
import { chatOutputSettings, outputTokenPrice, thinkingTokenPrice } from "@/lib/model-output";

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

/** 2026-10-30 기준 운영 모델 (Gemini 3.8 Flash 60드립·Claude Opus 5.5 240드립은 생각 미지원, DeepSeek V4 Pro 50드립은 생각 지원) */
const flash = { id: "gemini-3-8-flash", cost: 60, supportsReasoning: true };
const pro = { id: "deepseek-v4-pro", cost: 50, supportsReasoning: true };
const opus = { id: "claude-opus-5-5", cost: 240, supportsReasoning: true };
const free = { id: "deepseek-v4-flash", cost: 0, supportsReasoning: true };

/** Flash 출력 추가 차감 (생각 빠름) */
const flashOutput = (outputTokens: number, multiplier = 2, truncated = false) =>
  replyExtraCharge({ model: flash, multiplier, thinking: "low", outputTokens, reasoningTokens: 0, truncated });

describe("출력·생각 단가 (투킷 모델표 비율)", () => {
  it("넘친 출력 100토큰당 정가의 6%, 생각 100토큰당 3%를 반올림하고 1드립보다 적게 받지 않는다", () => {
    assert.deepEqual([outputTokenPrice(60), outputTokenPrice(240), outputTokenPrice(10)], [4, 14, 1]);
    assert.deepEqual([outputTokenPrice(50), thinkingTokenPrice(pro), thinkingTokenPrice({ ...pro, cost: 10 })], [3, 2, 1]);
  });

  it("Claude·GPT, 생각 수준대로 생각하지 않는 모델(Gemini 3.8 Flash·Gemini 4 Argon·Carbon·Hydrogen·Gemini Helium·Qwen 3.7 Plus·Kimi K2.6), 추론 미지원 모델은 생각 단가가 0이고, 무료 모델은 둘 다 0이다", () => {
    assert.equal(thinkingTokenPrice(opus), 0);
    assert.equal(thinkingTokenPrice({ id: "openai-gpt-6-sol", cost: 200, supportsReasoning: true }), 0);
    assert.equal(thinkingTokenPrice({ id: "openai-gpt-61-terra", cost: 35, supportsReasoning: true }), 0);
    const uncontrolled = [
      flash,
      { id: "gemini-4-argon", cost: 120, supportsReasoning: true },
      { id: "gemini-4-carbon", cost: 240, supportsReasoning: true },
      { id: "gemini-4-hydrogen", cost: 150, supportsReasoning: true },
      { id: "gemini-helium", cost: 70, supportsReasoning: true },
      { id: "qwen-3-7-plus", cost: 15, supportsReasoning: true },
      { id: "kimi-k2-6", cost: 40, supportsReasoning: true },
    ];
    assert.deepEqual(uncontrolled.map(thinkingTokenPrice), [0, 0, 0, 0, 0, 0, 0]);
    assert.equal(thinkingTokenPrice({ id: "zai-org-glm-5-2", cost: 50, supportsReasoning: true }), 2);
    assert.equal(thinkingTokenPrice({ ...pro, supportsReasoning: false }), 0);
    assert.deepEqual([outputTokenPrice(0), thinkingTokenPrice(free)], [0, 0]);
  });
});

describe("답변 뒤 출력 추가 차감", () => {
  it("기본 출력 토큰(Gemini 1,300)과 딱 맞으면 받지 않고, 1토큰만 넘어도 한 구간을 받는다", () => {
    assert.equal(flashOutput(1300).drips, 0);
    assert.deepEqual([flashOutput(1301).outputUnits, flashOutput(1301).drips], [1, 4]);
    assert.deepEqual([flashOutput(1400).outputUnits, flashOutput(1401).outputUnits], [1, 2]);
  });

  it("Claude 등은 기본 출력 토큰이 1,500이다", () => {
    const opusOutput = (outputTokens: number) => replyExtraCharge({ model: opus, multiplier: 2, thinking: "low", outputTokens, reasoningTokens: 0 });
    assert.equal(opusOutput(1500).drips, 0);
    assert.equal(opusOutput(1501).drips, 14);
  });

  it("출력량 배수의 상한(기본 × 배수)까지만 세서 보내기 전 '최대'를 넘지 않는다", () => {
    assert.deepEqual([flashOutput(2600).outputUnits, flashOutput(2600).drips], [13, 52]);
    assert.deepEqual([flashOutput(9999).outputTokens, flashOutput(9999).drips], [2600, 52]);
    assert.equal(flashOutput(9999).drips, replyExtraMax(flash, 2, "low").total);
    // 1x는 상한이 기본이라 넘쳐 써도 추가 차감이 없다.
    assert.equal(flashOutput(5000, 1).drips, 0);
    // 1.25x(1,625토큰)는 넘친 325토큰을 4구간으로 센다.
    assert.equal(flashOutput(5000, 1.25).outputUnits, 4);
  });

  it("출력 상한·제한 시간에 잘린 답변은 받지 않는다", () => {
    assert.equal(flashOutput(2600, 2, true).drips, 0);
    assert.equal(replyExtraCharge({ model: flash, multiplier: 4, thinking: "high", outputTokens: 5000, reasoningTokens: 3000, truncated: true }).drips, 0);
  });

  it("무료 모델은 받지 않는다", () => {
    assert.equal(replyExtraCharge({ model: free, multiplier: 4, thinking: "high", outputTokens: 6000, reasoningTokens: 4000 }).drips, 0);
    assert.equal(replyExtraMax(free, 4, "high").total, 0);
  });
});

describe("답변 뒤 생각 추가 차감", () => {
  const think = (thinking: "low" | "mid" | "high", reasoningTokens: number, model: typeof pro = pro) =>
    replyExtraCharge({ model, multiplier: 1, thinking, outputTokens: 1000, reasoningTokens });

  it("보통·깊음에서 200토큰을 넘은 추론 100토큰 구간마다 받는다", () => {
    assert.equal(think("mid", 200).drips, 0);
    assert.deepEqual([think("mid", 201).thinkingUnits, think("mid", 201).thinking], [1, 2]);
    assert.equal(think("high", 1200).thinking, 20);
  });

  it("빠름은 추론이 나와도 받지 않는다 (끌 수 없는 모델의 숨은 추론 포함)", () => {
    assert.deepEqual([think("low", 3000).drips, think("low", 3000).reasoningTokens], [0, 0]);
  });

  it("생각을 지원하지 않는 모델(Claude·GPT·Gemini 3.8 Flash·추론 미지원)은 단계와 관계없이 받지 않는다", () => {
    assert.equal(think("high", 3000, opus).drips, 0);
    assert.equal(think("high", 3000, flash).drips, 0);
    assert.equal(think("high", 3000, { ...pro, supportsReasoning: false }).drips, 0);
  });

  it("추론 여유분(보통 2,000·깊음 6,000토큰)까지만 센다", () => {
    assert.deepEqual([think("mid", 99999).reasoningTokens, think("mid", 99999).thinking], [2000, 36]);
    assert.deepEqual([think("high", 99999).reasoningTokens, think("high", 99999).thinking], [6000, 116]);
    assert.equal(think("high", 99999).thinking, replyExtraMax(pro, 1, "high").thinking);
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

describe("보내기 전 '최대'와 잔액에 맞춘 출력량", () => {
  it("1x·2x·4x의 최대 출력 추가 차감 (Flash 60·Opus 240)과 생각 최대 (DeepSeek V4 Pro 50)", () => {
    assert.deepEqual([1, 2, 4].map((m) => replyExtraMax(flash, m, "low").output), [0, 52, 156]);
    assert.deepEqual([1, 2, 4].map((m) => replyExtraMax(opus, m, "high").total), [0, 210, 630]);
    assert.deepEqual([replyExtraMax(flash, 2, "high").total, replyExtraMax(flash, 2, "low").total], [52, 52]);
    assert.deepEqual([replyExtraMax(pro, 1, "mid").thinking, replyExtraMax(pro, 1, "high").thinking], [36, 116]);
  });

  it("잔액이 '최대'에 못 미치면 받을 수 있는 가장 큰 배수로 낮춘다", () => {
    const pick = (budget: number) => affordableOutput(flash, { multiplier: 4, thinking: "low" }, budget);
    assert.deepEqual(pick(156), { multiplier: 4, thinking: "low" });
    assert.deepEqual(pick(155), { multiplier: 3, thinking: "low" });
    assert.deepEqual(pick(104), { multiplier: 3, thinking: "low" });
    assert.deepEqual(pick(103), { multiplier: 2, thinking: "low" });
    assert.deepEqual(pick(0), { multiplier: 1, thinking: "low" });
    // 기본도 못 내면(음수) 차감에서 거절되므로 추가 차감이 없는 1x로만 낮춘다.
    assert.deepEqual(pick(-10), { multiplier: 1, thinking: "low" });
  });

  it("1x로도 생각 '최대'를 낼 수 없으면 생각 단계를 낮춘다", () => {
    // DeepSeek V4 Pro(50드립): 출력 최대 1.25x 12·1.5x 24·2x 45, 생각 최대 보통 36·깊음 116
    const pick = (budget: number) => affordableOutput(pro, { multiplier: 2, thinking: "high" }, budget);
    assert.deepEqual(pick(161), { multiplier: 2, thinking: "high" });
    assert.deepEqual(pick(160), { multiplier: 1.5, thinking: "high" });
    assert.deepEqual(pick(116), { multiplier: 1, thinking: "high" });
    assert.deepEqual(pick(115), { multiplier: 2, thinking: "mid" });
    assert.deepEqual(pick(80), { multiplier: 1.5, thinking: "mid" });
    assert.deepEqual(pick(35), { multiplier: 1.5, thinking: "low" });
    assert.deepEqual(pick(23), { multiplier: 1.25, thinking: "low" });
  });

  it("추가 차감이 없는 모델은 낮추지 않는다", () => {
    assert.deepEqual(affordableOutput(free, { multiplier: 4, thinking: "high" }, 0), { multiplier: 4, thinking: "high" });
    assert.deepEqual(affordableOutput(opus, { multiplier: 1, thinking: "high" }, 0), { multiplier: 1, thinking: "high" });
  });

  it("보내기 전에는 기본 몫만 받고, 출력·생각은 '최대'로 따로 알려 준다", () => {
    const price = messageCost({ model: { ...pro, tier: "standard" }, multiplier: 2, thinking: "mid", unlimitedPass: false, noteExtended: true, memoryChunks: 0 });
    assert.deepEqual(
      [price.base, price.note, price.total, price.outputMax, price.thinkingMax, price.extraMax, price.outputUnit, price.thinkingUnit],
      [50, 5, 55, 45, 36, 81, 3, 2],
    );
    const gemini = messageCost({ model: { ...flash, tier: "standard" }, multiplier: 2, thinking: "mid", unlimitedPass: false, noteExtended: false, memoryChunks: 0 });
    assert.deepEqual([gemini.extraMax, gemini.thinkingMax, gemini.thinkingUnit], [52, 0, 0]);
    const claude = messageCost({ model: { ...opus, tier: "premium" }, multiplier: 2, thinking: "high", unlimitedPass: false, noteExtended: false, memoryChunks: 0 });
    assert.deepEqual([claude.extraMax, claude.thinkingUnit], [210, 0]);
  });

  it("무제한 이용권으로 기본 차감이 면제돼도 출력·생각은 정가 기준으로 붙는다", () => {
    const price = messageCost({ model: { ...flash, tier: "standard" }, multiplier: 4, thinking: "low", unlimitedPass: true, noteExtended: false, memoryChunks: 0 });
    assert.deepEqual([price.base, price.total, price.extraMax], [0, 0, 156]);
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

it("짧은 출력은 명시적으로 고른 경우만 적용하고 기본액·기억·생각·부족액 처리와 무료 고정은 유지한다", () => {
  const input = { model: { ...pro, tier: "standard" }, unlimitedPass: false, noteExtended: true, memoryChunks: 12, thinking: "mid" as const };
  const normal = messageCost({ ...input, multiplier: 1 });
  for (const multiplier of [0.5, 0.75] as const) {
    const settings = { modelConfig: { mode: "bulk" as const, outputLevel: multiplier, thinkingLevel: "low", models: [] } };
    assert.equal(chatOutputSettings({ model: flash, settings }).multiplier, multiplier);
    assert.equal(chatOutputSettings({ model: flash, settings, requested: { multiplier: 1 } }).multiplier, 1);
    assert.equal(chatOutputSettings({ model: free, settings, requested: { multiplier } }).multiplier, 1);
    assert.deepEqual(messageCost({ ...input, multiplier }), normal);
    assert.equal(replyExtraCharge({ ...input, multiplier, outputTokens: 3000, reasoningTokens: 5000 }).drips, normal.extraMax);
    assert.deepEqual(affordableOutput(pro, { multiplier, thinking: "high" }, 0), { multiplier, thinking: "low" });
  }
  assert.deepEqual(affordableOutput(pro, { multiplier: 4, thinking: "high" }, 0), { multiplier: 1, thinking: "low" });
});
