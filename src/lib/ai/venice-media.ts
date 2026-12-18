import "server-only";
import { inReview } from "@/db";
import { guardedVenice } from "@/lib/mobile/ai-transport";
import { isMockMode } from "@/lib/ai/provider";

/*
 * Venice 이미지 생성·음성 합성 클라이언트.
 * https://docs.venice.ai/api-reference/endpoint/image/generate
 * https://docs.venice.ai/api-reference/endpoint/audio/speech
 * API 키가 없으면(모의 모드) 개발용 대체 결과를 돌려준다.
 */

function baseUrl() {
  return (process.env.VENICE_BASE_URL ?? "https://api.venice.ai/api/v1").replace(/\/+$/, "");
}

function send(kind: "image" | "edit" | "voice", guard?: () => Promise<void>) {
  if (guard) return (url: string, init: RequestInit) => guardedVenice(kind, url, init, guard);
  if (inReview()) throw Error("review_disabled");
  return fetch;
}

function authHeaders() {
  return { authorization: `Bearer ${process.env.VENICE_API_KEY}`, "content-type": "application/json" };
}

export class VeniceMediaError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** Venice가 결과를 만들고 요금을 매긴 뒤 검열 표시로 막은 경우 (원가 기록용) */
    public readonly billed = false,
  ) {
    super(message);
  }
}

async function failure(res: Response, fallback: string): Promise<never> {
  await res.body?.cancel().catch(() => undefined);
  console.error(`[venice] ${fallback} HTTP ${res.status}`);
  if (res.status === 402) throw new VeniceMediaError("AI 서버 크레딧이 부족해요. 관리자에게 문의해 주세요.", res.status);
  if (res.status === 429) throw new VeniceMediaError("요청이 많아요. 잠시 후 다시 시도해 주세요.", res.status);
  throw new VeniceMediaError(fallback, res.status);
}

// ── 이미지 ──────────────────────────────────────────────────────────────

export type ImageRequest = {
  model: string;
  prompt: string;
  negativePrompt?: string;
  /** aspect: aspect_ratio 사용, pixel: width/height 사용 */
  sizing: "aspect" | "pixel";
  aspectRatio: string;
  /** 성인 인증 사용자의 성인 캐릭터 이미지일 때만 false */
  safeMode: boolean;
  seed?: number;
  /** 프롬프트 반영 강도와 추론 스텝 (태그 프롬프트 모델만, 없으면 모델 기본값) */
  cfgScale?: number;
  steps?: number;
  /** 품질별 가격이 있는 모델의 품질 (low·medium·high, 보내지 않으면 Venice 기본 high로 그리고 청구한다) */
  quality?: string;
  /** 요청 제한 시간 (기본 110초) */
  timeoutMs?: number;
};

export type GeneratedImage = { bytes: Uint8Array; contentType: string; blurred: boolean };

export const PIXEL_SIZES: Record<string, [number, number]> = {
  "1:1": [1024, 1024],
  "3:4": [896, 1184],
  "2:3": [832, 1248],
  "9:16": [720, 1280],
  "4:3": [1184, 896],
  "3:2": [1248, 832],
  "16:9": [1280, 720],
};

export async function generateImage(req: ImageRequest, beforeSend?: () => Promise<void>): Promise<GeneratedImage> {
  if (isMockMode()) return mockImage(req);
  const [width, height] = PIXEL_SIZES[req.aspectRatio] ?? PIXEL_SIZES["1:1"];
  const res = await send("image", beforeSend)(`${baseUrl()}/image/generate`, {
    method: "POST",
    redirect: "error",
    headers: authHeaders(),
    signal: AbortSignal.timeout(req.timeoutMs ?? 110_000),
    body: JSON.stringify({
      model: req.model,
      prompt: req.prompt.slice(0, 1500),
      ...(req.negativePrompt ? { negative_prompt: req.negativePrompt.slice(0, 1500) } : {}),
      ...(req.sizing === "aspect" ? { aspect_ratio: req.aspectRatio } : { width, height }),
      format: "webp",
      hide_watermark: true,
      safe_mode: req.safeMode,
      ...(req.seed ? { seed: req.seed } : {}),
      ...(req.cfgScale ? { cfg_scale: req.cfgScale } : {}),
      ...(req.steps ? { steps: req.steps } : {}),
      ...(req.quality ? { quality: req.quality } : {}),
    }),
  });
  if (!res.ok) await failure(res, "이미지를 만들지 못했어요");
  if (res.headers.get("x-venice-is-content-violation") === "true") {
    throw new VeniceMediaError("이용 정책에 맞지 않는 이미지라 만들 수 없어요. 프롬프트를 바꿔 주세요.", 422, true);
  }
  const body = (await res.json()) as { images?: string[] };
  const b64 = body.images?.[0];
  if (!b64) throw new VeniceMediaError("이미지를 만들지 못했어요", 502);
  return {
    bytes: Uint8Array.from(Buffer.from(b64, "base64")),
    contentType: "image/webp",
    blurred: res.headers.get("x-venice-is-blurred") === "true",
  };
}

export type EditRequest = {
  model: string;
  prompt: string;
  /** 참조 이미지 (등록된 캐릭터 그림) */
  image: Uint8Array;
  aspectRatio: string;
  safeMode: boolean;
  /** 요청 제한 시간 (기본 150초) */
  timeoutMs?: number;
};

const POLICY_DETAIL = /content|policy|safety|moderat|violat|nsfw/i;

/**
 * 참조 이미지를 편집해 같은 인물로 새 장면을 그린다 (/image/edit, 응답은 이미지 바이트).
 * 검열(위반·블러·정책 거부)은 422로 던져 호출한 쪽이 다른 모델로 넘길 수 있게 한다.
 */
export async function editImage(req: EditRequest, beforeSend?: () => Promise<void>): Promise<GeneratedImage> {
  if (isMockMode()) return mockImage({ ...req, prompt: `참조 편집 · ${req.model}`, sizing: "aspect" }, "모의 참조 편집");
  const res = await send("edit", beforeSend)(`${baseUrl()}/image/edit`, {
    method: "POST",
    redirect: "error",
    headers: authHeaders(),
    signal: AbortSignal.timeout(req.timeoutMs ?? 150_000),
    body: JSON.stringify({
      model: req.model,
      prompt: req.prompt.slice(0, 1500),
      image: Buffer.from(req.image).toString("base64"),
      aspect_ratio: req.aspectRatio,
      resolution: "1K",
      output_format: "webp",
      safe_mode: req.safeMode,
    }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    if ([400, 403, 422].includes(res.status) && POLICY_DETAIL.test(detail)) {
      console.error(`[venice] ${req.model} 편집 거부 HTTP ${res.status}`);
      throw new VeniceMediaError("이용 정책에 맞지 않는 이미지라 만들 수 없어요.", 422);
    }
    console.error(`[venice] ${req.model} 편집 실패 HTTP ${res.status}`);
    if (res.status === 402) throw new VeniceMediaError("AI 서버 크레딧이 부족해요. 관리자에게 문의해 주세요.", 402);
    if (res.status === 429) throw new VeniceMediaError("요청이 많아요. 잠시 후 다시 시도해 주세요.", 429);
    throw new VeniceMediaError("이미지를 만들지 못했어요", res.status);
  }
  if (res.headers.get("x-venice-is-content-violation") === "true" || res.headers.get("x-venice-is-blurred") === "true") {
    throw new VeniceMediaError("이용 정책에 맞지 않는 이미지라 만들 수 없어요.", 422, true);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length) throw new VeniceMediaError("이미지를 만들지 못했어요", 502);
  const type = res.headers.get("content-type") ?? "";
  return { bytes, contentType: type.startsWith("image/") ? type : "image/webp", blurred: false };
}

function mockImage(req: ImageRequest, title = "모의 이미지"): GeneratedImage {
  const [w, h] = PIXEL_SIZES[req.aspectRatio] ?? PIXEL_SIZES["1:1"];
  const hue = [...req.prompt].reduce((a, c) => (a + c.charCodeAt(0)) % 360, 0);
  const label = req.prompt.replace(/[<>&"']/g, "").slice(0, 40);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,25%)"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<text x="50%" y="46%" fill="#fff" font-size="${Math.round(w / 18)}" font-family="sans-serif" text-anchor="middle">${title}</text>
<text x="50%" y="56%" fill="#ffffffcc" font-size="${Math.round(w / 32)}" font-family="sans-serif" text-anchor="middle">${label}</text>
</svg>`;
  return { bytes: new TextEncoder().encode(svg), contentType: "image/svg+xml", blurred: false };
}

// ── 음성 ────────────────────────────────────────────────────────────────

export type SpeechRequest = { model: string; voice: string; input: string; speed?: number };

export async function synthesizeSpeech(req: SpeechRequest, beforeSend?: () => Promise<void>): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (isMockMode()) {
    throw new VeniceMediaError("음성 듣기는 VENICE_API_KEY를 설정해야 쓸 수 있어요", 503);
  }
  const res = await send("voice", beforeSend)(`${baseUrl()}/audio/speech`, {
    method: "POST",
    redirect: "error",
    headers: authHeaders(),
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: req.model,
      voice: req.voice,
      input: req.input.slice(0, 4000),
      response_format: "mp3",
      speed: req.speed ?? 1,
    }),
  });
  if (!res.ok) await failure(res, "음성을 만들지 못했어요");
  return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get("content-type") ?? "audio/mpeg" };
}
