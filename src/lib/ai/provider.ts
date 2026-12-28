import "server-only";
import { inReview } from "@/db";
import { guardedVenice } from "@/lib/mobile/ai-transport";
import { createOpenAICompatible, type MetadataExtractor, type OpenAICompatibleProviderSettings } from "@ai-sdk/openai-compatible";
import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { developerTurnContext } from "@/lib/ai/prompt";
import { veniceOptions } from "@/lib/ai/venice-options";

export const isMockMode = () => !process.env.VENICE_API_KEY;

type ConvertUsage = NonNullable<OpenAICompatibleProviderSettings["convertUsage"]>;
type VeniceUsage = NonNullable<Parameters<ConvertUsage>[0]> & {
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null; cache_creation_input_tokens?: number | null } | null;
};

/**
 * Venice 사용량 → AI SDK 사용량. 기본 변환은 캐시 쓰기 토큰을 버리므로 Venice 필드를 직접 읽는다.
 * 실측(2026-10): Claude 계열은 cache_creation_input_tokens(쓰기)·cache_read_input_tokens(읽기)를, 나머지는
 * prompt_tokens_details.cached_tokens(읽기)를 주고, prompt_tokens는 캐시 토큰을 포함한다.
 */
const convertVeniceUsage: ConvertUsage = (raw) => {
  const usage = raw as VeniceUsage | null | undefined;
  const prompt = usage?.prompt_tokens ?? undefined;
  const completion = usage?.completion_tokens ?? undefined;
  const cacheRead = usage?.prompt_tokens_details?.cached_tokens ?? usage?.cache_read_input_tokens ?? 0;
  const cacheWrite = usage?.cache_creation_input_tokens ?? usage?.prompt_tokens_details?.cache_creation_input_tokens ?? 0;
  const reasoning = usage?.completion_tokens_details?.reasoning_tokens ?? 0;
  return {
    inputTokens: {
      total: prompt,
      noCache: prompt === undefined ? undefined : Math.max(0, prompt - cacheRead - cacheWrite),
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: completion,
      text: completion === undefined ? undefined : Math.max(0, completion - reasoning),
      reasoning,
    },
    raw: (usage ?? undefined) as ReturnType<ConvertUsage>["raw"],
  };
};

/** Venice가 응답(스트림이면 마지막 청크)에 적어 주는 청구액. DIEM으로 낸 몫도 같은 단가라 더한다. */
function reportedCost(body: unknown) {
  const cost = (body as { cost?: { usd?: unknown; diem?: unknown } } | null)?.cost;
  if (!cost || typeof cost.usd !== "number") return undefined;
  return cost.usd + (typeof cost.diem === "number" ? cost.diem : 0);
}

/** 청구액을 providerMetadata.venice.costUsd로 넘긴다 (lib/ai/usage.ts가 원가로 쓴다). */
const veniceCostExtractor: MetadataExtractor = {
  extractMetadata: async ({ parsedBody }) => {
    const costUsd = reportedCost(parsedBody);
    return costUsd === undefined ? undefined : { venice: { costUsd } };
  },
  createStreamExtractor: () => {
    let costUsd: number | undefined;
    return {
      processChunk: (chunk) => {
        costUsd = reportedCost(chunk) ?? costUsd;
      },
      buildMetadata: () => (costUsd === undefined ? undefined : { venice: { costUsd } }),
    };
  },
};

function makeVenice(beforeSend?: () => Promise<void>, kind: "chat" | "check" = "chat") {
  const review = beforeSend ? inReview() : false;
  return createOpenAICompatible({
    ...(beforeSend && { fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      return guardedVenice(kind, input, init ?? {}, beforeSend, review);
    } }),
    name: "venice",
    apiKey: process.env.VENICE_API_KEY,
    baseURL: process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1",
    includeUsage: true,
    convertUsage: convertVeniceUsage,
    metadataExtractor: veniceCostExtractor,
    transformRequestBody: developerTurnContext,
  });
}
const venice = makeVenice();

/** Venice 모델 ID로 언어 모델을 만든다. API 키가 없으면 개발용 모의 모델을 돌려준다. */
export function languageModel(modelId: string, beforeSend?: () => Promise<void>, kind: "chat" | "check" = "chat"): LanguageModel {
  if (beforeSend) {
    if (isMockMode()) throw Error("provider");
    return makeVenice(beforeSend, kind)(modelId);
  }
  if (inReview()) return makeVenice(async () => { throw Error("unscoped_ai"); })(modelId);
  if (isMockMode()) return mockModel(modelId);
  return venice(modelId);
}

/** 보조 작업 모델. 기본은 무료 기본 모델과 같은 DeepSeek V4 Flash(생각 끄기가 듣고 대화 기록 캐시가 작동, 2026-10 출시 결정) */
export function utilityModelId() {
  return process.env.VENICE_UTILITY_MODEL ?? "deepseek-v4-flash";
}

/** 비회원 체험의 답변 모델. 가입한 뒤 처음 쓰는 기본 모델과 같은 것으로 맞춘다 (lib/guest/reply.ts) */
export function guestModelId() {
  return process.env.VENICE_GUEST_MODEL ?? "gemini-3-8-flash";
}

/** 보조 작업(요약·추천 답장·자동 심사·프롬프트 생성)용 모델과 Venice 옵션. 생각을 끄되, 끌 수 없는 모델(GLM 5.3 Flash 등)은 low로 보낸다. */
export function utilityModel(modelId = utilityModelId()) {
  return { model: languageModel(modelId), providerOptions: veniceOptions({ model: { id: modelId } }) };
}

/** 성인 장면 이미지 프롬프트를 쓰는 무검열 모델. 일반 보조 모델은 노골적 장면을 돌려 쓰거나 거절한다. */
export function adultUtilityModelId() {
  return process.env.VENICE_ADULT_UTILITY_MODEL ?? "venice-uncensored-1-2";
}

/** 성인 장면의 태그 프롬프트 전용 모델. 문장으로 쓰는 장면과 일반 보조 작업에는 쓰지 않는다. */
export function adultTagModelId() {
  return process.env.VENICE_ADULT_TAG_MODEL ?? "deepseek-v4-1-flash-uncensored";
}

export function embeddingModelId() {
  return process.env.VENICE_EMBEDDING_MODEL ?? "text-embedding-multilingual-e5-large-instruct";
}

/** 세부기억 검색용 임베딩 모델 (모의 모드에서는 쓰지 않는다) */
export function embeddingModel() {
  if (inReview()) throw Error("review_disabled");
  return venice.embeddingModel(embeddingModelId());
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
      const text = mockReply(promptText(options.prompt), false) + mockStatusWindow(options.prompt);
      const chunks = text.match(/.{1,6}/gsu) ?? [text];
      return {
        stream: simulateReadableStream({
          initialDelayInMs: 200,
          // 이어보기·중단을 손으로 확인할 때 MOCK_CHUNK_DELAY_MS로 늦출 수 있다 (개발용).
          chunkDelayInMs: Number(process.env.MOCK_CHUNK_DELAY_MS) || 25,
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

function messageText(message: PromptMessage) {
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map((p: { type?: string; text?: string }) => (p.type === "text" ? p.text : "")).join("");
  }
  return "";
}

function promptText(prompt: PromptMessage[]) {
  const last = [...prompt].reverse().find((m) => m.role === "user");
  return last ? messageText(last) : "";
}

/**
 * 고정 상태창을 켠 캐릭터면(프롬프트에 <hud …/> 견본이 있다, lib/status-window.ts) 모의 답변 끝에도 값을 채운 태그를 붙인다.
 * 마지막 견본은 형식 리마인더의 것이라 항목 이름·순서가 그대로다.
 */
function mockStatusWindow(prompt: PromptMessage[]) {
  const sample = prompt.map(messageText).join("\n").match(/<hud [^>]*\/>/g)?.at(-1);
  if (!sample) return "";
  // 모의 게임에서도 진척과 레벨 계산을 확인할 수 있게 한다. 실제 게임은 모델이 성과를 판정한다.
  if (sample.startsWith('<hud 레벨="…" 경험치="…"') && prompt.some(m => m.role === "system" && messageText(m).includes("# 채팅 게임"))) {
    const previous = prompt.filter(m => m.role === "assistant").map(messageText).join("\n").match(/<hud 레벨="\d+" 경험치="\d+"[^>]*\/>/g)?.at(-1);
    if (previous) return "\n" + previous.replace(/경험치="(\d+)"/, (_, value) => `경험치="${Number(value) + 25}"`);
  }
  let n = 0;
  return `\n${sample.replace(/"…"/g, () => `"모의 값 ${++n}"`)}`;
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
  if (process.env.MOBILE_CONFIG) return "그날의 약속을 기억해. 우리 다음 토요일에도 여기서 만날까?";
  const photo = /사진|셀카|selfie|photo/i.test(said) ? ' photo="테스트 공간에서 찍은 셀카"' : "";
  return [
    `<status date="모의 시간" location="테스트 공간" emotion="기본"${photo}/>`,
    `*잠시 당신의 말을 곱씹더니 천천히 고개를 든다.* "${echo || "..."}… 라고 했지?"`,
    "",
    "*이건 개발용 모의 응답이다. `.env.local`에 VENICE_API_KEY를 넣으면 선택한 모델이 실제로 답한다.*",
    '"자, 다음엔 무슨 이야기를 해볼까?"',
  ].join("\n");
}
