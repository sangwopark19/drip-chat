import type { ImageGender, ImageRatio, ImageStyleId } from "@/lib/image-styles";
import type { ImageBatch } from "@/lib/queries/images";

export type ImageTier = "pro" | "normal";

/** AI 이미지 생성 화면 설정 (서버에서 넘겨받는다) */
export type WorkspaceConfig = {
  /** 문장으로(프로) 장당 드립 */
  proCost: number;
  /** 키워드로(일반) 장당 드립 (켜진 일반 모델이 없으면 null: 키워드 방식을 숨긴다) */
  normalCost: number | null;
  /** 성인 이미지를 켤 수 있는 사용자 (노골적 수위 + 성인 인증) */
  canAdult: boolean;
  /** VENICE_API_KEY가 없어 예시 이미지가 만들어지는 모의 모드 */
  mock: boolean;
};

export type WorkspaceCharacter = {
  id: string;
  name: string;
  imageUrl: string | null;
  imageCount: number;
  isAdult: boolean;
  status: string;
};

/** AI 이미지 만들기 입력. 그림체·인물·구도·장수는 두 방식(문장으로·키워드로)이 같이 쓴다 */
export type ImageForm = {
  mode: ImageTier;
  prompt: string;
  keywords: string[];
  gender: ImageGender;
  style: ImageStyleId;
  aspectRatio: ImageRatio;
  count: number;
  /** 참고 그림 주소 (문장으로만) */
  reference: string | null;
  /** 성인 그림 (문장으로만) */
  adult: boolean;
};

export type { ImageBatch };

export type GeneratedResult = {
  batchId: string;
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
