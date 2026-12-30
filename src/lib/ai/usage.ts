import "server-only";
import { mobileConsentScope } from "@/lib/mobile/ai-policy";
import { eq, sql } from "drizzle-orm";
import { generateText, type LanguageModelUsage, type ProviderMetadata } from "ai";
import { db } from "@/db";
import { aiUsage, chatRooms } from "@/db/schema";
import { appAiGuard } from "@/lib/mobile/web-ai";
import { isMockMode, languageModel } from "@/lib/ai/provider";
import { VeniceMediaError } from "@/lib/ai/venice-media";
import { loadPrices, priceUsd } from "@/lib/ai/venice-pricing";

/*
 * Venice 호출 원가 기록 (ai_usage). 드립 차감액과 실제 원가를 요청 단위로 맞춰 보기 위한 것이다.
 * - 텍스트: Venice가 응답에 적은 청구액(providerMetadata.venice.costUsd)을 우선 쓰고, 없으면 단가표로 계산한다.
 * - 이미지·음성·임베딩: 단가표(venice_prices)로 계산한다. 단가가 없으면 비워 두고 단가 동기화 때 채운다.
 * - 실패도 남긴다. HTTP 오류는 청구되지 않은 것으로(0), 검열 표시와 함께 온 이미지는 청구된 것으로 본다.
 * 기록이 실패해도 요청은 그대로 진행한다. 모의 모드(VENICE_API_KEY 없음)는 Venice를 부르지 않으므로 기록하지 않는다.
 */

export const USAGE_KINDS = [
  "chat",
  "regenerate",
  "suggest",
  "memory",
  "embedding",
  "image",
  "image_edit",
  "image_prompt",
  "tts",
  "generate",
  "preview",
  "review",
] as const;

export type UsageKind = (typeof USAGE_KINDS)[number];

export const USAGE_KIND_LABEL: Record<UsageKind, string> = {
  chat: "대화",
  regenerate: "다시 생성",
  suggest: "추천 답변·대신 쓰기",
  memory: "기억 요약",
  embedding: "기억 임베딩",
  image: "이미지 생성",
  image_edit: "참조 편집",
  image_prompt: "이미지 프롬프트",
  tts: "음성 듣기",
  generate: "캐릭터 자동 생성",
  preview: "제작 미리보기",
  review: "등록 심사",
};

/** 원가를 누구·어디에 붙일지. 방만 알면 사용자·캐릭터는 방에서 찾는다. */
export type UsageScope = { userId?: string | null; roomId?: string | null; characterId?: string | null; messageId?: string | null };

export type UsageTag = UsageScope & { kind: UsageKind };

export type UsageRecord = UsageTag & {
  modelId: string;
  promptTokens?: number;
  cachedReadTokens?: number;
  cacheWriteTokens?: number;
  completionTokens?: number;
  /** 이미지 장수, TTS 글자 수 */
  units?: number;
  /** 이미지 요청에 보낸 품질 (품질별 가격이 있는 모델의 원가 계산용) */
  quality?: string;
  /** Venice가 응답에 적은 청구액 (있으면 단가 계산보다 우선) */
  reportedUsd?: number | null;
  /** false: Venice가 청구하지 않은 실패 (원가 0) */
  billed?: boolean;
  chargedDrips?: number;
  paidDrips?: number;
  ok?: boolean;
  note?: string;
};

const count = (n: number | undefined) => (Number.isFinite(n) ? Math.max(0, Math.round(n!)) : 0);

export async function recordUsage(entry: UsageRecord) {
  if (isMockMode()) return;
  try {
    let userId = entry.userId ?? null;
    let characterId = entry.characterId ?? null;
    if (entry.roomId && (!userId || !characterId)) {
      const [room] = await db
        .select({ userId: chatRooms.userId, characterId: chatRooms.characterId })
        .from(chatRooms)
        .where(eq(chatRooms.id, entry.roomId));
      userId ??= room?.userId ?? null;
      characterId ??= room?.characterId ?? null;
    }
    const amounts = {
      promptTokens: count(entry.promptTokens),
      cachedReadTokens: count(entry.cachedReadTokens),
      cacheWriteTokens: count(entry.cacheWriteTokens),
      completionTokens: count(entry.completionTokens),
      units: count(entry.units),
    };
    const { usdCost, costSource } = await usageCost(entry, amounts);
    await db.insert(aiUsage).values({
      userId,
      roomId: entry.roomId ?? null,
      adminTest: entry.roomId ? sql`exists(select 1 from ${chatRooms} where ${chatRooms.id} = ${entry.roomId} and ${chatRooms.adminTest})` : false,
      characterId,
      messageId: entry.messageId ?? null,
      kind: entry.kind,
      modelId: entry.modelId,
      ...amounts,
      usdCost,
      costSource,
      chargedDrips: count(entry.chargedDrips),
      paidDrips: count(entry.paidDrips),
      ok: entry.ok ?? true,
      note: (entry.note ?? "").slice(0, 200),
    });
  } catch (err) {
    console.error("[usage] 원가를 기록하지 못했어요", err instanceof Error ? err.name : "error");
  }
}

async function usageCost(entry: UsageRecord, amounts: Parameters<typeof priceUsd>[1]) {
  if (typeof entry.reportedUsd === "number" && Number.isFinite(entry.reportedUsd)) {
    return { usdCost: entry.reportedUsd, costSource: "venice" };
  }
  if (entry.billed === false) return { usdCost: 0, costSource: "unbilled" };
  const price = (await loadPrices()).get(entry.modelId);
  const usd = price ? priceUsd(price, amounts, entry.quality) : null;
  return usd === null ? { usdCost: null, costSource: null } : { usdCost: usd, costSource: "price" };
}

/** AI SDK 텍스트 생성 결과(generateText 결과·streamText onEnd 이벤트)의 사용량과 Venice 청구액 */
export function textUsage(call: { totalUsage?: LanguageModelUsage; steps?: readonly { providerMetadata?: ProviderMetadata }[] }) {
  const u = call.totalUsage;
  const costs = (call.steps ?? []).map((s) => s.providerMetadata?.venice?.costUsd);
  const reported = costs.length > 0 && costs.every((c): c is number => typeof c === "number");
  return {
    promptTokens: u?.inputTokens,
    cachedReadTokens: u?.inputTokenDetails?.cacheReadTokens,
    cacheWriteTokens: u?.inputTokenDetails?.cacheWriteTokens,
    completionTokens: u?.outputTokens,
    reportedUsd: reported ? costs.reduce((sum, c) => sum + c, 0) : null,
  };
}

/** 실패 사유를 짧게 (원가 기록의 note) */
export function failureNote(err: unknown): string {
  if (err instanceof VeniceMediaError) return err.billed ? "censored" : `http_${err.status}`;
  const cause = (err as { lastError?: unknown } | null)?.lastError ?? err;
  const status = (cause as { statusCode?: unknown } | null)?.statusCode;
  if (typeof status === "number") return `http_${status}`;
  if (cause instanceof Error) {
    if (cause.name === "TimeoutError") return "timeout";
    if (cause.name === "AbortError") return "aborted";
    return mobileConsentScope() ? "error" : cause.message.slice(0, 120) || cause.name;
  }
  return "error";
}

type GenerateTextOptions = Parameters<typeof generateText>[0];

/** generateText를 부르고 원가를 남긴다. 실패하면 청구되지 않은 실패로 남기고 오류를 그대로 던진다. */
export async function generateTextWithUsage(options: GenerateTextOptions, usage: UsageTag, revalidate?: () => Promise<void>) {
  const modelId = typeof options.model === "string" ? options.model : options.model.modelId;
  try {
    // 앱에서 시작한 호출만 전송 직전에 동의와 수신처를 확인한다. 웹은 개인정보처리방침의 위탁·국외 이전 근거로 보내 별도 동의가 없다.
    const app = revalidate && appAiGuard(usage, usage.kind === "image_prompt" ? "image" : "chat_memory", modelId);
    const guard = revalidate && (async () => {
      if (!app) throw Error("restricted");
      await app();
      await revalidate();
    });
    const result = await generateText(guard ? { ...options, model: languageModel(modelId, guard), maxRetries: 0 } : options);
    await recordUsage({ ...usage, modelId, ...textUsage(result) });
    return result;
  } catch (err) {
    await recordUsage({ ...usage, modelId, ok: false, billed: false, note: failureNote(err) });
    if (mobileConsentScope()) throw Error("provider_failure");
    throw err;
  }
}
