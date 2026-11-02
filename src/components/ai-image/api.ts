import type { ImageGender } from "@/lib/image-styles";
import type { GeneratedResult, ImageTier } from "./types";

/** POST /api/images/* 오류 (status·code로 충전 유도 등을 구분한다) */
export class ImageApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export type GenerateBody = {
  tier: ImageTier;
  prompt: string;
  keywords: string[];
  gender: ImageGender | "";
  style: string;
  aspectRatio: string;
  count: number;
  characterId?: string | null;
  referenceUrl?: string | null;
  adult: boolean;
};

async function post<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ImageApiError("네트워크 연결을 확인해 주세요", 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) throw new ImageApiError(data.error ?? "요청을 처리하지 못했어요", res.status, data.code);
  return data;
}

export function requestImages(body: GenerateBody) {
  return post<GeneratedResult>("/api/images/generate", body);
}

export type SuggestBody = {
  characterId?: string | null;
  character?: { name: string; description: string; details: Record<string, string | undefined> };
  keywords?: string[];
  gender?: string;
  scene?: string;
};

export async function requestPromptSuggestion(body: SuggestBody) {
  const data = await post<{ prompt: string }>("/api/images/suggest", body);
  return data.prompt;
}

/** 이미지 비율 문자열을 CSS aspect-ratio 값으로 */
export function cssAspect(ratio: string) {
  const [w, h] = ratio.split(":").map(Number);
  return w > 0 && h > 0 ? `${w} / ${h}` : "1 / 1";
}

/** 저장한 프롬프트 앞에 붙은 성별 표현을 떼어 낸다 (생성 기록을 다시 불러올 때) */
export function splitGenderPrefix(prompt: string): { gender: ImageGender | null; prompt: string } {
  const match = /^adult (woman|man),\s*/i.exec(prompt);
  if (!match) return { gender: null, prompt };
  return { gender: match[1].toLowerCase() === "woman" ? "female" : "male", prompt: prompt.slice(match[0].length) };
}

/** 일반 생성 기록의 프롬프트(키워드를 쉼표로 이은 것)를 키워드로 되돌린다 */
export function splitKeywords(prompt: string) {
  return prompt
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

export function downloadName(id: string, url: string) {
  const ext = /\.(\w{3,4})(?:\?|$)/.exec(url)?.[1] ?? "webp";
  return `drip-ai-${id.slice(0, 8)}.${ext}`;
}
