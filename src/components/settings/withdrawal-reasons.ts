/** 회원 탈퇴 사유 (서버 액션과 탈퇴 화면이 함께 쓴다) */
export const WITHDRAWAL_REASONS = [
  { value: "no_character", label: "마음에 드는 캐릭터가 없어요" },
  { value: "quality", label: "대화 품질이 기대에 못 미쳐요" },
  { value: "price", label: "이용 요금이 부담돼요" },
  { value: "rarely", label: "자주 이용하지 않아요" },
  { value: "other_service", label: "다른 서비스를 이용할 거예요" },
  { value: "privacy", label: "개인정보가 걱정돼요" },
  { value: "rejoin", label: "새 계정으로 다시 가입할 거예요" },
  { value: "other", label: "기타" },
] as const;

export type WithdrawalReason = (typeof WITHDRAWAL_REASONS)[number]["value"];

export const WITHDRAWAL_DETAIL_MAX = 300;
/** 비밀번호가 없는(소셜 가입) 계정이 탈퇴할 때 입력할 확인 문구 */
export const WITHDRAWAL_CONFIRM_TEXT = "탈퇴합니다";
