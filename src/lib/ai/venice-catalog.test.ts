import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fetchVeniceTextModels } from "@/lib/ai/venice-catalog";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Venice /models?type=text 응답 일부 (2026-10-21 실제 값에서 필요한 필드만) */
const BODY = {
  data: [
    {
      id: "gemini-3-8-flash",
      model_spec: { name: "Gemini 3.8 Flash", capabilities: { supportsReasoning: true, supportsReasoningEffort: false } },
    },
    {
      id: "kimi-k2-6",
      model_spec: {
        name: "Kimi K2.6",
        capabilities: {
          supportsReasoning: true,
          supportsReasoningEffort: true,
          reasoningEffortOptions: ["none", "low", "medium", "high"],
          defaultReasoningEffort: "high",
        },
      },
    },
    {
      id: "venice-uncensored-1-2",
      model_spec: { name: "Venice Uncensored", capabilities: { supportsReasoning: false, supportsReasoningEffort: false } },
    },
    { id: "odd-model", model_spec: { capabilities: { supportsReasoning: true, reasoningEffortOptions: ["low", 3, "", null] } } },
  ],
};

describe("fetchVeniceTextModels 생각 수준 목록", () => {
  it("Venice capabilities.reasoningEffortOptions를 읽고, 없으면 빈 배열로 둔다", async () => {
    globalThis.fetch = (async () => Response.json(BODY)) as typeof fetch;
    const models = new Map((await fetchVeniceTextModels()).map((m) => [m.id, m]));
    assert.deepEqual(models.get("gemini-3-8-flash")?.reasoningEffortOptions, []);
    assert.deepEqual(models.get("kimi-k2-6")?.reasoningEffortOptions, ["none", "low", "medium", "high"]);
    assert.deepEqual(models.get("venice-uncensored-1-2")?.reasoningEffortOptions, []);
    assert.equal(models.get("venice-uncensored-1-2")?.supportsReasoning, false);
    // 문자열이 아닌 값은 버린다
    assert.deepEqual(models.get("odd-model")?.reasoningEffortOptions, ["low"]);
  });
});
