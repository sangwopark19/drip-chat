import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roomCacheKey, veniceOptions } from "@/lib/ai/venice-options";

const BASE = { include_venice_system_prompt: false, enable_web_search: "off", strip_thinking_response: true };
const OFF = { venice: { venice_parameters: { ...BASE, disable_thinking: true } } };
const LOW = { venice: { venice_parameters: BASE, reasoningEffort: "low" } };

/** ai_models 행처럼 추론 지원 모델 */
const reasoning = (id: string) => ({ id, supportsReasoning: true });

describe("veniceOptions 생각 끄기", () => {
  it("생각 끄기가 듣지 않는 모델은 disable_thinking 대신 low를 보낸다", () => {
    for (const id of ["gemini-3-8-flash", "gemini-3-6-flash", "z-ai-glm-5-3-flash", "abliteration-abliterated-model-large-v2", "claude-opus-5-5"]) {
      assert.deepEqual(veniceOptions({ thinking: "none", model: reasoning(id) }), LOW, id);
    }
  });

  it("Gemini 4(Carbon·Hydrogen, Carbon으로 이어질 Argon)는 생각 끄기에 빈 답변이 나와 low를 보낸다", () => {
    for (const id of ["gemini-4-carbon", "gemini-4-hydrogen", "gemini-4-argon"]) {
      assert.deepEqual(veniceOptions({ thinking: "none", model: reasoning(id) }), LOW, id);
      assert.deepEqual(veniceOptions({ model: reasoning(id) }), LOW, id);
    }
  });

  it("Gemini Helium은 low보다 추론이 적은 minimal을 보내고, 고른 생각 수준은 그대로 보낸다", () => {
    const at = (reasoningEffort: string) => ({ venice: { venice_parameters: BASE, reasoningEffort } });
    assert.deepEqual(veniceOptions({ thinking: "none", model: reasoning("gemini-helium") }), at("minimal"));
    assert.deepEqual(veniceOptions({ model: reasoning("gemini-helium") }), at("minimal"));
    assert.deepEqual(veniceOptions({ thinking: "high", model: reasoning("gemini-helium") }), at("high"));
  });

  it("나머지 추론 모델은 지금처럼 disable_thinking을 보낸다 (Qwen은 low를 보내면 오히려 생각을 켠다)", () => {
    for (const id of ["qwen-3-7-plus", "qwen-3-8-flash", "kimi-k2-6", "deepseek-v4-flash", "claude-sonnet-5-5", "gemini-3-1-pro-preview"]) {
      assert.deepEqual(veniceOptions({ thinking: "none", model: reasoning(id) }), OFF, id);
    }
  });

  it("thinking을 주지 않으면 생각 끄기로 본다", () => {
    assert.deepEqual(veniceOptions({ model: reasoning("z-ai-glm-5-3-flash") }), LOW);
    assert.deepEqual(veniceOptions({ model: reasoning("kimi-k2-6") }), OFF);
  });

  it("보조 작업처럼 추론 지원 여부를 모르면 추론 모델로 보고 같은 규칙을 쓴다", () => {
    assert.deepEqual(veniceOptions({ model: { id: "z-ai-glm-5-3-flash" } }), LOW);
    assert.deepEqual(veniceOptions({ model: { id: "venice-uncensored-1-2" } }), OFF);
    assert.deepEqual(veniceOptions({ model: null }), OFF);
  });

  it("추론을 지원하지 않는 모델에는 생각 설정을 보내지 않는다", () => {
    assert.deepEqual(veniceOptions({ thinking: "none", model: { id: "venice-uncensored-1-2", supportsReasoning: false } }), {
      venice: { venice_parameters: BASE },
    });
  });
});

describe("방별 고정 키", () => {
  const room = "4f1b3c1e-6f0a-4a53-9d5f-2f6f8a1d7c10";

  it("같은 방은 늘 같은 값, 다른 방은 다른 값이고 방 번호를 드러내지 않는다", () => {
    assert.equal(roomCacheKey(room), roomCacheKey(room));
    assert.notEqual(roomCacheKey(room), roomCacheKey("4f1b3c1e-6f0a-4a53-9d5f-2f6f8a1d7c11"));
    assert.match(roomCacheKey(room), /^[0-9a-f]{32}$/);
    assert.ok(!roomCacheKey(room).includes(room.slice(0, 8)));
  });

  it("넘길 때만 prompt_cache_key를 더하고 나머지 옵션은 그대로다", () => {
    const model = reasoning("gemini-4-carbon");
    assert.deepEqual(veniceOptions({ model, cacheKey: "k" }), { venice: { ...LOW.venice, prompt_cache_key: "k" } });
    assert.deepEqual(veniceOptions({ model }), LOW);
  });
});

describe("veniceOptions 생각 켜기", () => {
  it("고른 생각 수준을 그대로 보내고 disable_thinking은 보내지 않는다", () => {
    for (const id of ["gemini-3-8-flash", "kimi-k2-6"]) {
      assert.deepEqual(veniceOptions({ thinking: "medium", model: reasoning(id) }), {
        venice: { venice_parameters: BASE, reasoningEffort: "medium" },
      });
    }
  });

  it("추론 미지원이거나 지원 여부를 모르면 생각 수준을 보내지 않는다", () => {
    assert.deepEqual(veniceOptions({ thinking: "high", model: { id: "venice-uncensored-1-2", supportsReasoning: false } }), {
      venice: { venice_parameters: BASE },
    });
    assert.deepEqual(veniceOptions({ thinking: "high", model: null }), { venice: { venice_parameters: BASE } });
  });
});
