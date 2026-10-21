import type { ImageGender } from "./constants";
import type { ImageKeyword } from "./keywords";

/** 서버(lib/images.ts)에서 넘겨받는 이미지 모델·옵션 */
export type StudioModel = {
  id: string;
  name: string;
  description: string;
  cost: number;
  aspectRatios: string[];
  allowsAdult: boolean;
  isDefault: boolean;
};

export type StudioStyle = { id: string; label: string };

export type StudioConfig = {
  models: StudioModel[];
  styles: StudioStyle[];
  aspectLabels: Record<string, string>;
  maxCount: number;
  /** 성인 인증 + 성인작 탐색을 켠 사용자 */
  canAdult: boolean;
  /** VENICE_API_KEY가 없어 예시 이미지가 만들어지는 모의 모드 */
  mock: boolean;
};

export type StudioCharacter = {
  id: string;
  name: string;
  imageUrl: string | null;
  imageCount: number;
  isAdult: boolean;
  status: string;
};

export type StudioForm = {
  characterId: string | null;
  prompt: string;
  keywords: ImageKeyword[];
  gender: ImageGender;
  style: string;
  aspectRatio: string;
  count: number;
  modelId: string;
  adult: boolean;
};

export type GeneratedResult = {
  images: { id: string; url: string }[];
  balance: number;
  /** 이미지에 쓸 수 있는 충전 드립 잔액 */
  paidBalance: number;
  unitCost: number;
  failed: number;
  model: { id: string; name: string };
  aspectRatio: string;
  prompt: string;
};

export type ResultImage = {
  id: string;
  url: string;
  prompt: string;
  aspectRatio: string;
  isAdult: boolean;
  rating: number | null;
  feedback: string;
};
