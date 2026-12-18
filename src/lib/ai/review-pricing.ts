import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, inReview } from "@/db";
import { aiModels, imageModels, mobileEnvironment, venicePrices, type VenicePricing } from "@/db/schema";
import { aiPolicy, type AiPolicy } from "@/lib/mobile/ai-policy";
import { reviewKey } from "@/lib/mobile/ai-transport";
import { assertReviewMarker } from "@/lib/store/review";
import { utilityModelId } from "./provider";
import { invalidatePriceCache } from "./venice-pricing";

const interval = 12 * 60 * 60 * 1000;
const rate = z.object({ usd: z.number().positive() });
const cacheRate = z.object({ usd: z.number().nonnegative() });
const tokenRates = z.object({
  input: rate,
  output: rate,
  cache_input: cacheRate.optional(),
  cache_write: cacheRate.optional(),
});
const text = tokenRates.extend({
  extended: tokenRates.partial().extend({ context_token_threshold: z.int().positive() }).optional(),
});
const image = z
  .object({
    generation: rate.optional(),
    resolutions: z.object({ "1K": rate }).optional(),
    quality: z.object({ "1K": z.object({ high: rate }) }).optional(),
  })
  .refine((row) => !!(row.quality || row.resolutions || row.generation));
const tts = z.object({ input: rate });
const prices = { text, image, tts };
type Kind = keyof typeof prices;
const catalog = z.object({ data: z.array(z.object({ id: z.string(), type: z.string(), model_spec: z.unknown() })) });
const spec = z.object({
  pricing: z.unknown(),
  offline: z.boolean().optional(),
  capabilities: z
    .object({ supportsVision: z.boolean().optional(), supportsReasoning: z.boolean().optional() })
    .optional(),
  maxCompletionTokens: z.int().positive().optional(),
  availableContextTokens: z.int().positive().optional(),
});

function requiredModels(policy: AiPolicy) {
  const models = new Map<string, Kind>();
  const utility = utilityModelId();
  if (!Object.hasOwn(policy.recipients.chat_memory, utility)) throw Error("review_memory_model");
  for (const id of [policy.chat, policy.check, policy.vision, utility]) models.set(id, "text");
  if (models.has(policy.scene) || models.has(policy.speech) || policy.scene === policy.speech)
    throw Error("review_model");
  models.set(policy.scene, "image");
  models.set(policy.speech, "tts");
  return models;
}

// https://docs.venice.ai/api-reference/endpoint/models/list
// GET에 대화·토큰 본문·회원 정보는 포함하지 않는다. 인증이 필요한 경우에만 심사 키를 같은 주소로 보낸다.
async function fetchCatalog(key: string) {
  const endpoint = "https://api.venice.ai/api/v1/models?type=all";
  const signal = AbortSignal.timeout(20_000);
  const get = (token?: string) =>
    fetch(endpoint, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal,
      headers: { accept: "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    });
  let response = await get();
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    response = await get(key);
  }
  if (!response.ok) throw Error("review_catalog");
  return catalog.parse(await response.json()).data;
}

export async function syncReviewPrices() {
  if (!inReview()) throw Error("review_scope");
  const key = reviewKey(),
    policy = aiPolicy();
  if (!key || !policy) throw Error("review_policy");
  assertReviewMarker((await db.select().from(mobileEnvironment))[0]);
  const required = requiredModels(policy);
  const [chat] = await db
    .select({ id: aiModels.id })
    .from(aiModels)
    .where(and(eq(aiModels.id, policy.chat), eq(aiModels.enabled, true)));
  const [scene] = await db
    .select({ ratios: imageModels.aspectRatios })
    .from(imageModels)
    .where(and(eq(imageModels.id, policy.scene), eq(imageModels.enabled, true), eq(imageModels.allowsAdult, false)));
  if (!chat || !scene?.ratios.includes("1:1")) throw Error("review_seed");
  const stored = await db
    .select()
    .from(venicePrices)
    .where(inArray(venicePrices.modelId, [...required.keys()]));
  const now = Date.now();
  if (
    stored.length === required.size &&
    stored.every((row) => {
      const type = required.get(row.modelId);
      const age = now - row.updatedAt.getTime();
      return type && type === row.type && age >= 0 && age < interval && prices[type].safeParse(row.pricing).success;
    })
  )
    return { synced: 0 };

  const models = await fetchCatalog(key);
  const rows = [...required].map(([modelId, type]) => {
    const matches = models.filter((row) => row.id === modelId);
    if (matches.length !== 1 || matches[0].type !== type) throw Error("review_model");
    const model = spec.parse(matches[0].model_spec);
    if (model.offline || (modelId === policy.vision && model.capabilities?.supportsVision === false))
      throw Error("review_model");
    const pricing: VenicePricing = prices[type].parse(model.pricing);
    return { modelId, type, pricing, updatedAt: new Date(now) };
  });
  const chatSpec = spec.parse(models.find((row) => row.id === policy.chat)?.model_spec);
  // 일부 모델이 사라졌거나 응답 형식이 달라진 경우 전체 시각을 갱신하지 않는다.
  await db.transaction(async (tx) => {
    assertReviewMarker((await tx.select().from(mobileEnvironment).for("share"))[0]);
    // 원가 카탈로그의 실제 지원 옵션만 갱신한다. 승인된 사용자 차감액과 노출 상태는 보존한다.
    if (
      chatSpec.capabilities?.supportsReasoning !== undefined ||
      chatSpec.maxCompletionTokens ||
      chatSpec.availableContextTokens
    ) {
      await tx
        .update(aiModels)
        .set({
          supportsReasoning: chatSpec.capabilities?.supportsReasoning,
          maxOutputTokens: chatSpec.maxCompletionTokens,
          contextTokens: chatSpec.availableContextTokens,
        })
        .where(eq(aiModels.id, policy.chat));
    }
    await tx
      .insert(venicePrices)
      .values(rows)
      .onConflictDoUpdate({
        target: venicePrices.modelId,
        set: { type: sql`excluded.type`, pricing: sql`excluded.pricing`, updatedAt: sql`excluded.updated_at` },
        setWhere: sql`${venicePrices.updatedAt} < excluded.updated_at`,
      });
  });
  invalidatePriceCache();
  return { synced: rows.length };
}
