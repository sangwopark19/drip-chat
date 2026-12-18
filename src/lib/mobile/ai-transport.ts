import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, inReview } from "@/db";
import { venicePrices, type VenicePricing } from "@/db/schema";
import { priceUsd } from "@/lib/ai/venice-pricing";
import { aiPolicy, liveConsent } from "./ai-policy";
import { reserveCall, settleCall } from "./budget";

type Mode = "chat" | "check" | "image" | "edit" | "voice";
const paths = {
  chat: "chat/completions",
  check: "chat/completions",
  image: "image/generate",
  edit: "image/edit",
  voice: "audio/speech",
};

export function reviewKey(env: Record<string, string | undefined> = process.env) {
  const key = env.MOBILE_REVIEW_VENICE_API_KEY?.trim();
  if (env.MOBILE_REVIEW_AI_ENABLED !== "true" || !key || key === env.VENICE_API_KEY?.trim()) return null;
  return key;
}

export function textUpper(pricing: VenicePricing, bytes: number, maxTokens: number, exchange: number) {
  const rates = [pricing, pricing.extended];
  const input = Math.max(
    ...rates.flatMap((p) => [p?.input?.usd ?? 0, p?.cache_input?.usd ?? 0, p?.cache_write?.usd ?? 0]),
  );
  const output = Math.max(...rates.map((p) => p?.output?.usd ?? 0));
  if (!pricing.input?.usd || !pricing.output?.usd || !(input > 0 && output > 0)) throw Error("missing_price");
  const upper = Math.ceil((bytes * input + maxTokens * output) * exchange);
  if (!Number.isSafeInteger(upper) || upper < 1) throw Error("missing_price");
  return upper;
}

async function trialQuote(kind: Mode, raw: BodyInit | null | undefined, exchange: number) {
  if (typeof raw !== "string") throw Error("missing_price");
  const req = JSON.parse(raw);
  const [price] = await db.select().from(venicePrices).where(eq(venicePrices.modelId, req.model));
  if (!price || Date.now() - price.updatedAt.getTime() > 48 * 3600_000) throw Error("missing_price");
  if (kind === "chat") {
    const limit = req.max_completion_tokens ?? req.max_tokens;
    if (price.type !== "text" || !Number.isSafeInteger(limit) || limit < 1) throw Error("missing_price");
    return textUpper(price.pricing, Buffer.byteLength(raw) + 2048, limit, exchange);
  }
  if (price.type !== (kind === "voice" ? "tts" : kind === "edit" ? "inpaint" : "image")) throw Error("missing_price");
  const usd = priceUsd(
    price,
    {
      units: kind === "voice" ? req.input.length : 1,
      promptTokens: 0,
      cachedReadTokens: 0,
      cacheWriteTokens: 0,
      completionTokens: 0,
    },
    req.quality,
  );
  if (!usd || usd <= 0) throw Error("missing_price");
  return Math.ceil(usd * 1e6 * exchange);
}

// 심사 전용 키로 받은 텍스트 청구액만 확인한다. 사용량이 없거나 파싱 실패 시 미결로 남긴다.
export function readTrialCost(text: string) {
  const frames = /(?:^|\n)data:/.test(text)
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter((line) => line && line !== "[DONE]")
    : [text];
  for (const frame of frames.reverse()) {
    const cost = JSON.parse(frame)?.cost;
    if (typeof cost?.usd === "number") {
      const amount = cost.usd + (cost.diem ?? 0);
      if (Number.isFinite(amount) && amount >= 0) return amount;
    }
  }
  return null;
}

export async function guardedVenice(
  kind: Mode,
  input: RequestInfo | URL,
  init: RequestInit,
  guard: () => Promise<void>,
  review = inReview(),
) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.href !== "https://api.venice.ai/api/v1/" + paths[kind] || init.method !== "POST" || review !== inReview())
    throw Error("provider");
  const next: RequestInit = { ...init, redirect: "error", cache: "no-store" };
  if (!review) {
    if (liveConsent() && process.env.MOBILE_AI_ENABLED !== "true") throw Error("provider");
    await guard();
    return fetch(input, next);
  }
  const key = reviewKey();
  const policy = aiPolicy();
  if (!key || !policy) throw Error("review_disabled");
  const headers = new Headers(init.headers);
  headers.set("authorization", "Bearer " + key);
  next.headers = headers;
  // 정밀 검사는 생성 ID별 단일 호출 제약과 예약을 live-provider에서 이미 적용했다.
  if (kind === "check") {
    await guard();
    return fetch(input, next);
  }
  const upper = await trialQuote(kind, init.body, policy.krwPerUsd);
  const id = "review-" + randomUUID();
  if (!(await reserveCall({ kind: kind === "edit" ? "image" : kind, key: id, generation: id, pool: "trial", upper })))
    throw Error("budget_closed");
  try {
    await guard();
  } catch (error) {
    await settleCall(id, 0);
    throw error;
  }
  const result = await fetch(input, next);
  if (!result.ok) return result;
  if (kind !== "chat") {
    await settleCall(id, upper);
    return result;
  }
  // 심사 응답에서만 청구 확인을 마친 뒤 동일한 스트림을 전달한다. 공급자 본문은 메모리 밖으로 내보내지 않는다.
  const reader = result.body?.getReader();
  if (!reader) throw Error("provider");
  const chunks: Buffer[] = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if ((length += part.value.byteLength) > 4_000_000) {
      await reader.cancel();
      throw Error("provider");
    }
    chunks.push(Buffer.from(part.value));
  }
  const bytes = Buffer.concat(chunks);
  const cost = readTrialCost(bytes.toString());
  if (cost === null) throw Error("unconfirmed");
  const actual = Math.ceil(cost * 1e6 * policy.krwPerUsd);
  if (!(await settleCall(id, actual)) || actual > upper) throw Error("budget_closed");
  return new Response(new Uint8Array(bytes), { status: result.status, headers: result.headers });
}
