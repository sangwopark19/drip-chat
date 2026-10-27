/** AI 이미지 화면 공용 상수 (서버·클라이언트 공용) */

export const IMAGE_PROMPT_MAX = 1500;
export const IMAGE_KEYWORDS_MAX = 20;
export const IMAGE_KEYWORD_MAX_LENGTH = 30;
/** 라이브러리 편집 모드에서 한 번에 지울 수 있는 장수 */
export const IMAGE_DELETE_MAX = 50;

/** 아쉬워요 사유 */
export const IMAGE_FEEDBACK_REASONS = [
  { value: "prompt_mismatch", label: "프롬프트와 달라요" },
  { value: "setting_mismatch", label: "캐릭터 설정과 달라요" },
  { value: "repetitive", label: "비슷한 이미지만 나와요" },
  { value: "inappropriate", label: "부적절해요" },
  { value: "other", label: "기타" },
] as const;

export type ImageFeedbackCode = (typeof IMAGE_FEEDBACK_REASONS)[number]["value"];

export const IMAGE_FEEDBACK_CODES = IMAGE_FEEDBACK_REASONS.map((r) => r.value) as [ImageFeedbackCode, ...ImageFeedbackCode[]];

export function feedbackLabel(value: string) {
  if (!value) return "";
  if (value.startsWith("other:")) return `기타: ${value.slice(6)}`;
  return IMAGE_FEEDBACK_REASONS.find((r) => r.value === value)?.label ?? value;
}

/** 여성향(BL·HL) 서비스라 남성을 먼저 둔다 */
export const IMAGE_GENDERS = [
  { value: "male", label: "남성" },
  { value: "female", label: "여성" },
] as const;

export type ImageGender = (typeof IMAGE_GENDERS)[number]["value"];
