/*
 * AI 이미지 생성 스타일·비율·성별 (서버·화면·견본 그림 스크립트 공용, 2026-11 투킷 AI 이미지 화면과 같은 구성).
 * 스타일 견본 그림은 public/images/ai-style/{성별}/{스타일}.webp 이고 `pnpm art:styles`로 만든다.
 */

export const IMAGE_GENDERS = [
  { value: "female", label: "여성" },
  { value: "male", label: "남성" },
] as const;

export type ImageGender = (typeof IMAGE_GENDERS)[number]["value"];

export const IMAGE_STYLES = [
  {
    id: "pure",
    label: "순정",
    prompt: "Korean shoujo romance webtoon illustration, delicate fine line art, soft pastel colors, luminous gentle lighting, sparkling eyes",
  },
  {
    id: "fresh",
    label: "청량",
    prompt: "bright refreshing youthful webtoon illustration, clear blue sky and sunlight, crisp vivid colors, airy summer mood",
  },
  {
    id: "romance",
    label: "로판",
    prompt: "romance fantasy webtoon illustration, ornate aristocratic costume, elegant palace or castle, dramatic luxurious lighting",
  },
  {
    id: "anime",
    label: "애니",
    prompt: "vibrant Japanese anime illustration, bold saturated colors, clean cel shading, glittering effects",
  },
  {
    id: "cartoon",
    label: "카툰",
    prompt: "clean modern cartoon webtoon illustration, simplified shapes, flat soft colors, minimal shading, simple background",
  },
  {
    id: "oriental",
    label: "무협",
    prompt: "East Asian wuxia martial arts illustration, traditional flowing robes, ink wash accents, cinematic moonlit atmosphere",
  },
] as const;

export type ImageStyleId = (typeof IMAGE_STYLES)[number]["id"];

export const DEFAULT_IMAGE_STYLE: ImageStyleId = "pure";

/** 2026-11 투킷식 6종으로 바꾸기 전 스타일 ID → 지금 스타일 (같은 설정으로 다시 만들 때) */
const LEGACY_STYLE_IDS: Record<string, ImageStyleId> = { shoujo: "pure", "romance-fantasy": "romance", wuxia: "oriental" };

/** 바꾸기 전 스타일의 이름 (예전 기록 표시용) */
const LEGACY_STYLE_LABELS: Record<string, string> = {
  "": "자유",
  illustration: "일러스트",
  watercolor: "수채화",
  dark: "다크 판타지",
};

/** 지금 스타일 ID로 바꾼다. 대응하는 스타일이 없으면 null */
export function normalizeImageStyle(id: string): ImageStyleId | null {
  if (IMAGE_STYLES.some((s) => s.id === id)) return id as ImageStyleId;
  return LEGACY_STYLE_IDS[id] ?? null;
}

export function imageStyleLabel(id: string) {
  const current = normalizeImageStyle(id);
  return (current && IMAGE_STYLES.find((s) => s.id === current)?.label) ?? LEGACY_STYLE_LABELS[id] ?? id;
}

export function imageStylePrompt(id: string) {
  const current = normalizeImageStyle(id);
  return (current && IMAGE_STYLES.find((s) => s.id === current)?.prompt) ?? "";
}

export function imageStylePreview(gender: ImageGender, style: ImageStyleId) {
  return `/images/ai-style/${gender}/${style}.webp`;
}

/** 화면에서 고르는 비율 (투킷과 같은 순서) */
export const IMAGE_RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16"] as const;

export type ImageRatio = (typeof IMAGE_RATIOS)[number];

export const IMAGE_MAX_COUNT = 4;
