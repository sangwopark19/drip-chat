import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lowestEffort, veniceOptions, type ReasoningSupport } from "@/lib/ai/venice-options";

// Venice /models capabilities (2026-10-21)
const GEMINI_FLASH: ReasoningSupport = { supportsReasoning: true, reasoningEffortOptions: [] };
const GLM_FLASH: ReasoningSupport = { supportsReasoning: true, reasoningEffortOptions: [] };
const KIMI: ReasoningSupport = { supportsReasoning: true, reasoningEffortOptions: ["none", "low", "medium", "high"] };
const GEMINI_PRO: ReasoningSupport = { supportsReasoning: true, reasoningEffortOptions: ["low", "medium", "high"] };
const GPT_PRO: ReasoningSupport = { supportsReasoning: true, reasoningEffortOptions: ["medium", "high", "xhigh"] };
const UNCENSORED: ReasoningSupport = { supportsReasoning: false, reasoningEffortOptions: [] };
const NOT_SYNCED: ReasoningSupport = { supportsReasoning: true, reasoningEffortOptions: null };

const BASE = { include_venice_system_prompt: false, enable_web_search: "off", strip_thinking_response: true };

describe("veniceOptions 생각 끄기", () => {
  it("생각 수준 목록에 none이 없으면 disable_thinking 대신 low를 보낸다 (Gemini 3.8 Flash·GLM 5.3 Flash)", () => {
    for (const model of [GEMINI_FLASH, GLM_FLASH]) {
      assert.deepEqual(veniceOptions({ thinking: "none", model }), { venice: { venice_parameters: BASE, reasoningEffort: "low" } });
    }
  });

  it("none을 지원하면 지금처럼 disable_thinking을 보낸다 (Kimi K2.6·DeepSeek V4 Flash)", () => {
    assert.deepEqual(veniceOptions({ thinking: "none", model: KIMI }), {
      venice: { venice_parameters: { ...BASE, disable_thinking: true } },
    });
  });

  it("목록이 있으면 그중 가장 낮은 수준을 보낸다", () => {
    assert.equal(veniceOptions({ thinking: "none", model: GEMINI_PRO }).venice.reasoningEffort, "low");
    assert.equal(veniceOptions({ thinking: "none", model: GPT_PRO }).venice.reasoningEffort, "medium");
  });

  it("thinking을 주지 않으면 생각 끄기로 본다", () => {
    assert.deepEqual(veniceOptions({ model: GLM_FLASH }), veniceOptions({ thinking: "none", model: GLM_FLASH }));
  });

  it("동기화 전(목록 null)이거나 모델 정보가 없으면 지금처럼 disable_thinking을 보낸다", () => {
    const off = { venice: { venice_parameters: { ...BASE, disable_thinking: true } } };
    assert.deepEqual(veniceOptions({ thinking: "none", model: NOT_SYNCED }), off);
    // 보조 작업 모델이 ai_models에 없을 때
    assert.deepEqual(veniceOptions({ model: null }), off);
  });

  it("추론을 지원하지 않는 모델에는 생각 설정을 보내지 않는다", () => {
    assert.deepEqual(veniceOptions({ thinking: "none", model: UNCENSORED }), { venice: { venice_parameters: BASE } });
    assert.deepEqual(veniceOptions({ thinking: "high", model: UNCENSORED }), { venice: { venice_parameters: BASE } });
  });
});

describe("veniceOptions 생각 켜기", () => {
  it("고른 생각 수준을 그대로 보내고 disable_thinking은 보내지 않는다", () => {
    for (const model of [GEMINI_FLASH, KIMI, NOT_SYNCED]) {
      assert.deepEqual(veniceOptions({ thinking: "medium", model }), { venice: { venice_parameters: BASE, reasoningEffort: "medium" } });
    }
  });

  it("모델 정보가 없으면 생각 수준을 보내지 않는다", () => {
    assert.deepEqual(veniceOptions({ thinking: "high", model: null }), { venice: { venice_parameters: BASE } });
  });
});

describe("lowestEffort", () => {
  it("끌 수 있거나 모르면 undefined", () => {
    assert.equal(lowestEffort(KIMI), undefined);
    assert.equal(lowestEffort(NOT_SYNCED), undefined);
    assert.equal(lowestEffort(UNCENSORED), undefined);
    assert.equal(lowestEffort(null), undefined);
  });

  it("목록에 아는 수준이 없으면 low", () => {
    assert.equal(lowestEffort({ supportsReasoning: true, reasoningEffortOptions: ["turbo"] }), "low");
  });
});
