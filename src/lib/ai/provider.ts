import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { developerTurnContext } from "@/lib/ai/prompt";
import { veniceOptions } from "@/lib/ai/venice-options";

export const isMockMode = () => !process.env.VENICE_API_KEY;

const venice = createOpenAICompatible({
  name: "venice",
  apiKey: process.env.VENICE_API_KEY,
  baseURL: process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1",
  includeUsage: true,
  transformRequestBody: developerTurnContext,
});

/** Venice 모델 ID로 언어 모델을 만든다. API 키가 없으면 개발용 모의 모델을 돌려준다. */
export function languageModel(modelId: string): LanguageModel {
  if (isMockMode()) return mockModel(modelId);
  return venice(modelId);
}

export function utilityModelId() {
  return process.env.VENICE_UTILITY_MODEL ?? "z-ai-glm-5-3-flash";
}

/** 보조 작업(요약·추천 답장·자동 심사·프롬프트 생성)용 모델과 Venice 옵션. 생각을 끄되, 끌 수 없는 모델(GLM 5.3 Flash 등)은 low로 보낸다. */
export function utilityModel(modelId = utilityModelId()) {
  return { model: languageModel(modelId), providerOptions: veniceOptions({ model: { id: modelId } }) };
}

/** 성인 장면 이미지 프롬프트를 쓰는 무검열 모델. 일반 보조 모델은 노골적 장면을 돌려 쓰거나 거절한다. */
export function adultUtilityModelId() {
  return process.env.VENICE_ADULT_UTILITY_MODEL ?? "venice-uncensored-1-2";
}

/**
 * 성인 장면 태그 프롬프트(태그 프롬프트 이미지 모델용)를 쓰는 무검열 모델.
 * 실측(2026-10): venice-uncensored-1-2는 태그를 끝없이 반복하거나 행위 태그를 빠뜨렸고, gemma-4-uncensored는 6번 모두 장면대로 썼다.
 */
export function adultTagModelId() {
  return process.env.VENICE_ADULT_TAG_MODEL ?? "gemma-4-uncensored";
}

/** 세부기억 검색용 임베딩 모델 (모의 모드에서는 쓰지 않는다) */
export function embeddingModel() {
  return venice.embeddingModel(process.env.VENICE_EMBEDDING_MODEL ?? "text-embedding-multilingual-e5-large-instruct");
}

export { veniceOptions };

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
  // 채팅 라우트가 덧붙인 턴 문맥·형식 리마인더(withFormatReminder)는 빼고 사용자 입력만 본다.
  const said = userText.replace(/\n\n(?:<context>|\(형식:)[\s\S]*$/, "");
  const echo = said.replace(/\s+/g, " ").trim().slice(0, 40);
  const photo = /사진|셀카|selfie|photo/i.test(said) ? ' photo="테스트 공간에서 찍은 셀카"' : "";
  return [
    `<status date="모의 시간" location="테스트 공간" emotion="기본"${photo}/>`,
    `*잠시 당신의 말을 곱씹더니 천천히 고개를 든다.* "${echo || "..."}… 라고 했지?"`,
    "",
    "*이건 개발용 모의 응답이다. `.env.local`에 VENICE_API_KEY를 넣으면 선택한 모델이 실제로 답한다.*",
    '"자, 다음엔 무슨 이야기를 해볼까?"',
  ].join("\n");
}
