/** AI 이미지 화면 공용 상수 (서버·클라이언트 공용) */

/** 보이는 높이는 36px로 두고 누름 자리만 위아래로 44px까지 넓힌다. 여러 줄로 놓일 때는 간격 8px(gap-2)을 함께 쓴다 */
export const CHIP = "relative inline-flex h-9 items-center gap-1 rounded-full px-3 text-sub after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2";

export const IMAGE_PROMPT_MAX = 1000;
export const IMAGE_KEYWORDS_MAX = 20;
export const IMAGE_KEYWORD_MAX_LENGTH = 30;
/** 한 번에 지울 수 있는 장수 (생성 기록 여러 개를 지울 때도 이 장수 안에서) */
export const IMAGE_DELETE_MAX = 50;
/** 생성 기록 편집에서 한 번에 고를 수 있는 기록 수 (한 기록은 최대 4장) */
export const HISTORY_SELECT_MAX = 12;

/** 「별로예요」 사유 */
export const IMAGE_FEEDBACK_REASONS = [
  { value: "prompt_mismatch", label: "적은 장면과 달라요" },
  { value: "setting_mismatch", label: "그림체·인물 설정과 달라요" },
  { value: "repetitive", label: "비슷한 그림만 나와요" },
  { value: "inappropriate", label: "부적절한 그림이에요" },
  { value: "other", label: "다른 이유" },
] as const;

export type ImageFeedbackCode = (typeof IMAGE_FEEDBACK_REASONS)[number]["value"];

export const IMAGE_FEEDBACK_CODES = IMAGE_FEEDBACK_REASONS.map((r) => r.value) as [ImageFeedbackCode, ...ImageFeedbackCode[]];

/** 「마음에 들어요」·「별로예요」는 별점 칸에 5점·1점으로 남긴다 (관리자 화면의 별점 통계와 같이 쓴다) */
export const IMAGE_LIKE_RATING = 5;
export const IMAGE_DISLIKE_RATING = 1;
