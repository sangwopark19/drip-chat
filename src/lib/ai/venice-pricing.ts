import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, getDb, inReview, type Database } from "@/db";
import { aiUsage, venicePrices, type VenicePricing } from "@/db/schema";

/*
 * Venice 단가 동기화와 원가 계산.
 * 단가는 `pnpm models:sync`·관리자 화면·일일 예약 작업이 venice_prices에 받아 두고, 요청 경로는 그 표만 읽는다.
 * 서버 액션과 스크립트가 함께 쓰므로 server-only를 붙이지 않는다.
 *
 * 실측(2026-10, claude-haiku-5-5·glm·TTS): 아래 계산이 응답의 cost.usd·잔액 차이와 일치했다.
 * - 텍스트: (입력 − 캐시 읽기 − 캐시 쓰기)×input + 캐시 읽기×cache_input + 캐시 쓰기×cache_write + 출력(추론 포함)×output, 100만 토큰당
 * - TTS: 글자 수 × input, 100만 자당
 * - 이미지: 해상도 가격(1K) 또는 generation, 편집은 해상도 가격(1K) 또는 inpaint에 입력 이미지 추가 요금
 */

/** 원가 계산에 쓰는 Venice 모델 유형 */
const PRICED_TYPES = new Set(["text", "embedding", "image", "inpaint", "tts", "upscale"]);

/** 이미지 생성·편집 요청 해상도. 생성은 지정하지 않으면 1K, 편집은 lib/ai/venice-media.ts가 1K로 보낸다. */
const IMAGE_RESOLUTION = "1K";

export type PriceRow = { type: string; pricing: VenicePricing };

export type UsageAmounts = {
  promptTokens: number;
  cachedReadTokens: number;
  cacheWriteTokens: number;
  completionTokens: number;
  /** 이미지 장수, TTS 글자 수 */
  units: number;
};

type RawVeniceModel = { id?: unknown; type?: unknown; model_spec?: { pricing?: unknown } };

function veniceBaseUrl() {
  return (process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1").replace(/\/+$/, "");
}

const usd = (rate: { usd?: number } | undefined) => (typeof rate?.usd === "number" && Number.isFinite(rate.usd) ? rate.usd : undefined);

/** 단가표로 원가(USD)를 계산한다. 모델 유형에 필요한 단가가 없으면 null. quality는 이미지 요청에 보낸 품질(없으면 high). */
export function priceUsd(price: PriceRow, amounts: UsageAmounts, quality?: string): number | null {
  const p = price.pricing;
  switch (price.type) {
    case "text": {
      const threshold = p.extended?.context_token_threshold;
      const rates = p.extended && threshold && amounts.promptTokens > threshold ? { ...p, ...p.extended } : p;
      const input = usd(rates.input);
      if (input === undefined) return null;
      const read = Math.min(amounts.cachedReadTokens, amounts.promptTokens);
      const write = Math.min(amounts.cacheWriteTokens, amounts.promptTokens - read);
      const fresh = amounts.promptTokens - read - write;
      return (
        (fresh * input +
          read * (usd(rates.cache_input) ?? input) +
          write * (usd(rates.cache_write) ?? input) +
          amounts.completionTokens * (usd(rates.output) ?? 0)) /
        1e6
      );
    }
    case "embedding": {
      const input = usd(p.input);
      return input === undefined ? null : (amounts.promptTokens * input) / 1e6;
    }
    case "tts": {
      const input = usd(p.input);
      return input === undefined ? null : (amounts.units * input) / 1e6;
    }
    case "image":
    case "upscale": {
      const each = qualityPrice(p, quality) ?? usd(p.resolutions?.[IMAGE_RESOLUTION]) ?? usd(p.generation) ?? firstResolution(p);
      return each === undefined ? null : each * amounts.units;
    }
    case "inpaint": {
      const each = qualityPrice(p, quality) ?? usd(p.resolutions?.[IMAGE_RESOLUTION]) ?? usd(p.inpaint) ?? firstResolution(p);
      if (each === undefined) return null;
      // 참조 그림 1장을 넣는다 (included장까지는 기본 가격에 포함).
      const extraImages = Math.max(0, 1 - (p.inputImages?.included ?? 0));
      return (each + extraImages * (usd(p.inputImages?.additional) ?? 0)) * amounts.units;
    }
    default:
      return null;
  }
}

/** 품질별 가격이 있는 모델은 보낸 quality로, 보내지 않으면 기본 품질(high)로 청구된다 (Venice 이미지 편집 문서). */
function qualityPrice(p: VenicePricing, quality = "high") {
  return usd(p.quality?.[IMAGE_RESOLUTION]?.[quality]);
}

function firstResolution(p: VenicePricing) {
  const rates = Object.values(p.resolutions ?? {});
  return rates.length ? usd(rates[0]) : undefined;
}

// ── 단가 캐시 ───────────────────────────────────────────────────────────

const CACHE_TTL_MS = 10 * 60_000;
// 같은 프로세스에서 운영과 심사가 동시에 실행돼도 단가 캐시를 서로 읽지 않는다.
const priceCache = new WeakMap<Database, { at: number; prices: Map<string, PriceRow> }>();

export function invalidatePriceCache() {
  priceCache.delete(getDb());
}

/** 단가표 (프로세스 안에서 10분간 재사용한다) */
export async function loadPrices(): Promise<Map<string, PriceRow>> {
  const source = getDb();
  const cache = priceCache.get(source);
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.prices;
  const rows = await db.select({ modelId: venicePrices.modelId, type: venicePrices.type, pricing: venicePrices.pricing }).from(venicePrices);
  const prices = new Map(rows.map((r) => [r.modelId, { type: r.type, pricing: r.pricing }]));
  priceCache.set(source, { at: Date.now(), prices });
  return prices;
}

// ── 동기화 ──────────────────────────────────────────────────────────────

export type VenicePriceSyncResult = {
  /** 받아 저장한 모델 단가 수 */
  synced: number;
  /** 단가가 없어 비어 있던 원가 기록 중 이번에 채운 수 */
  filled: number;
};

/** Venice 공개 모델 목록에서 단가를 받아 venice_prices에 저장하고, 원가가 비어 있던 기록을 채운다. */
export async function syncVenicePrices(): Promise<VenicePriceSyncResult> {
  if (inReview()) throw Error("review_pricing_required");
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.VENICE_API_KEY) headers.authorization = `Bearer ${process.env.VENICE_API_KEY}`;
  const res = await fetch(`${veniceBaseUrl()}/models?type=all`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Venice 단가를 가져오지 못했습니다 (HTTP ${res.status})`);
  const body = (await res.json()) as { data?: RawVeniceModel[] };
  if (!Array.isArray(body.data)) throw new Error("Venice 모델 목록 응답 형식이 올바르지 않습니다");

  const rows = body.data.flatMap((m) => {
    const pricing = m.model_spec?.pricing;
    if (typeof m.id !== "string" || !m.id || typeof m.type !== "string" || !PRICED_TYPES.has(m.type)) return [];
    if (!pricing || typeof pricing !== "object" || Array.isArray(pricing)) return [];
    return [{ modelId: m.id, type: m.type, pricing: pricing as VenicePricing }];
  });

  for (let i = 0; i < rows.length; i += 100) {
    await db
      .insert(venicePrices)
      .values(rows.slice(i, i + 100))
      .onConflictDoUpdate({
        target: venicePrices.modelId,
        set: { type: sql`excluded.type`, pricing: sql`excluded.pricing`, updatedAt: new Date() },
      });
  }
  invalidatePriceCache();
  return { synced: rows.length, filled: await fillMissingUsageCosts() };
}

/**
 * 단가가 없어 원가를 비워 둔 기록을 지금 단가로 채운다 (단가가 생긴 모델만).
 * 단가표에 있는 모델의 행만 고르고 id 순으로 넘겨 가며 읽어, 채울 수 없는 행이 많아도 뒤의 행까지 닿는다.
 */
export async function fillMissingUsageCosts(batchSize = 1000) {
  const prices = await loadPrices();
  let filled = 0;
  let after: string | null = null;
  for (;;) {
    const rows = await db
      .select({
        id: aiUsage.id,
        modelId: aiUsage.modelId,
        promptTokens: aiUsage.promptTokens,
        cachedReadTokens: aiUsage.cachedReadTokens,
        cacheWriteTokens: aiUsage.cacheWriteTokens,
        completionTokens: aiUsage.completionTokens,
        units: aiUsage.units,
      })
      .from(aiUsage)
      .innerJoin(venicePrices, eq(venicePrices.modelId, aiUsage.modelId))
      .where(and(isNull(aiUsage.usdCost), after ? gt(aiUsage.id, after) : undefined))
      .orderBy(asc(aiUsage.id))
      .limit(batchSize);
    for (const row of rows) {
      const price = prices.get(row.modelId);
      const cost = price ? priceUsd(price, row) : null;
      if (cost === null) continue;
      await db.update(aiUsage).set({ usdCost: cost, costSource: "price" }).where(eq(aiUsage.id, row.id));
      filled++;
    }
    if (rows.length < batchSize) return filled;
    after = rows[rows.length - 1].id;
  }
}
