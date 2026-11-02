/** AI 이미지 화면 공용 상수 (서버·클라이언트 공용, 한도·문구는 투킷과 같다) */

export const IMAGE_PROMPT_MAX = 1000;
export const IMAGE_KEYWORDS_MAX = 20;
export const IMAGE_KEYWORD_MAX_LENGTH = 30;
/** 한 번에 지울 수 있는 장수 (생성 기록 여러 개를 지울 때도 이 장수 안에서) */
export const IMAGE_DELETE_MAX = 50;
/** 생성 기록 편집에서 한 번에 고를 수 있는 기록 수 (한 기록은 최대 4장) */
export const HISTORY_SELECT_MAX = 12;

/** 싫어요 사유 */
export const IMAGE_FEEDBACK_REASONS = [
  { value: "prompt_mismatch", label: "프롬프트와 다른 이미지를 생성했어요" },
  { value: "setting_mismatch", label: "설정과 다른 이미지를 생성했어요" },
  { value: "repetitive", label: "반복적인 이미지를 생성했어요" },
  { value: "inappropriate", label: "부적절한 이미지를 생성했어요" },
  { value: "other", label: "기타" },
] as const;

export type ImageFeedbackCode = (typeof IMAGE_FEEDBACK_REASONS)[number]["value"];

export const IMAGE_FEEDBACK_CODES = IMAGE_FEEDBACK_REASONS.map((r) => r.value) as [ImageFeedbackCode, ...ImageFeedbackCode[]];

/** 좋아요·싫어요는 별점 칸에 5점·1점으로 남긴다 (관리자 화면의 별점 통계와 같이 쓴다) */
export const IMAGE_LIKE_RATING = 5;
export const IMAGE_DISLIKE_RATING = 1;
