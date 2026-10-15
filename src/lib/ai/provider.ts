import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { ThinkingLevel } from "@/lib/config";

export const isMockMode = () => !process.env.VENICE_API_KEY;

const venice = createOpenAICompatible({
  name: "venice",
  apiKey: process.env.VENICE_API_KEY,
  baseURL: process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1",
  includeUsage: true,
});

/** Venice 모델 ID로 언어 모델을 만든다. API 키가 없으면 개발용 모의 모델을 돌려준다. */
export function languageModel(modelId: string): LanguageModel {
  if (isMockMode()) return mockModel(modelId);
  return venice(modelId);
}

export function utilityModelId() {
  return process.env.VENICE_UTILITY_MODEL ?? "deepseek-v4-flash";
}

/**
 * Venice 전용 옵션. Venice 기본 시스템 프롬프트를 끄지 않으면 캐릭터 설정과 충돌한다.
 * https://docs.venice.ai/api-reference/endpoint/chat/completions
 */
export function veniceOptions(opts: { thinking?: ThinkingLevel; supportsReasoning?: boolean } = {}) {
  const thinkingOff = !opts.thinking || opts.thinking === "none";
  return {
    venice: {
      venice_parameters: {
        include_venice_system_prompt: false,
        enable_web_search: "off",
        strip_thinking_response: true,
        ...(opts.supportsReasoning && thinkingOff ? { disable_thinking: true } : {}),
      },
      ...(opts.supportsReasoning && !thinkingOff ? { reasoningEffort: opts.thinking } : {}),
    },
  };
}

// ── 개발용 모의 모델 ─────────────────────────────────────────────────────

function mockModel(modelId: string): LanguageModel {
  const usage = {
    inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0, reasoning: 0 },
  };
  const finish = { unified: "stop" as const, raw: "stop" };
  return new MockLanguageModelV4({
    provider: "mock",
    modelId,
    doGenerate: async (options) => ({
      content: [{ type: "text", text: mockReply(promptText(options.prompt), true) }],
      finishReason: finish,
      usage,
      warnings: [],
    }),
    doStream: async (options) => {
      const text = mockReply(promptText(options.prompt), false);
      const chunks = text.match(/.{1,6}/gsu) ?? [text];
      return {
        stream: simulateReadableStream({
          initialDelayInMs: 200,
          chunkDelayInMs: 25,
          chunks: [
            { type: "stream-start" as const, warnings: [] },
            { type: "text-start" as const, id: "t0" },
            ...chunks.map((delta) => ({ type: "text-delta" as const, id: "t0", delta })),
            { type: "text-end" as const, id: "t0" },
            { type: "finish" as const, finishReason: finish, usage },
          ],
        }),
      };
    },
  });
}

type PromptMessage = { role: string; content: unknown };

function promptText(prompt: PromptMessage[]) {
  const last = [...prompt].reverse().find((m) => m.role === "user");
  if (!last) return "";
  if (typeof last.content === "string") return last.content;
  if (Array.isArray(last.content)) {
    return last.content.map((p: { type?: string; text?: string }) => (p.type === "text" ? p.text : "")).join("");
  }
  return "";
}

function mockReply(userText: string, json: boolean) {
  if (json) {
    return JSON.stringify({
      suggestions: ["*조용히 고개를 끄덕인다* 그래, 계속 얘기해 줘.", "그게 무슨 뜻이야?", "*주변을 둘러본다* 여긴 어디지?"],
      text: "모의 응답입니다. VENICE_API_KEY를 설정하면 실제 모델이 응답해요.",
    });
  }
  const echo = userText.replace(/\s+/g, " ").trim().slice(0, 40);
  return [
    '<status date="모의 시간" location="테스트 공간" emotion="기본"/>',
    `*잠시 당신의 말을 곱씹더니 천천히 고개를 든다.* "${echo || "..."}… 라고 했지?"`,
    "",
    "*이건 개발용 모의 응답이다. `.env.local`에 VENICE_API_KEY를 넣으면 선택한 모델이 실제로 답한다.*",
    '"자, 다음엔 무슨 이야기를 해볼까?"',
  ].join("\n");
}
