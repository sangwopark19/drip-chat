/*
 * 채팅 화면 선택지 (서버·클라이언트 공용, 순수 상수).
 */

/** 답변 평가 "아쉬워요" 사유 */
export const MESSAGE_FEEDBACK_REASONS = [
  { value: "repetitive", label: "같은 말·전개를 반복해요" },
  { value: "context", label: "앞뒤 맥락과 맞지 않아요" },
  { value: "passive", label: "전개가 수동적이에요" },
  { value: "cut", label: "답변이 중간에 끊겼어요" },
  { value: "inappropriate", label: "부적절한 내용이 있어요" },
  { value: "forgot", label: "앞의 내용을 기억하지 못해요" },
  { value: "impersonation", label: "내 말·행동을 대신 정해요" },
  { value: "verbose", label: "필요 이상으로 길어요" },
  { value: "error", label: "형식·언어가 깨졌어요" },
  { value: "other", label: "기타" },
] as const;
export type MessageFeedbackReason = (typeof MESSAGE_FEEDBACK_REASONS)[number]["value"];

/** 장면 이미지 "아쉬워요" 사유 */
export const IMAGE_FEEDBACK_REASONS = [
  { value: "character", label: "캐릭터 모습과 달라요" },
  { value: "context", label: "장면과 어울리지 않아요" },
  { value: "repetitive", label: "비슷한 이미지가 반복돼요" },
  { value: "inappropriate", label: "부적절한 이미지예요" },
  { value: "other", label: "기타" },
] as const;
export type ImageFeedbackReason = (typeof IMAGE_FEEDBACK_REASONS)[number]["value"];

/** 세부기억 목록 정렬 */
export const MEMORY_SORTS = [
  { value: "latest", label: "최신순" },
  { value: "oldest", label: "오래된순" },
  { value: "relevance", label: "관련도순" },
] as const;
export type MemorySort = (typeof MEMORY_SORTS)[number]["value"];

/** 장면 이미지 가로세로 비율 */
export const SCENE_IMAGE_ASPECT = "3:4";
