/** 프로필·페르소나 입력 제한 (클라이언트 폼과 서버 액션이 함께 쓴다) */
export const NICKNAME_MAX = 20;
export const BIO_MAX = 200;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export const PERSONA_NAME_MAX = 20;
export const PERSONA_DESCRIPTION_MAX = 1000;
export const PERSONAS_MAX = 10;

export const PREFERRED_GENDERS = [
  { value: "all", label: "전체", hint: "모든 캐릭터를 고르게 추천해요" },
  { value: "female", label: "여성향", hint: "여성 이용자 취향의 캐릭터를 먼저 보여 드려요" },
  { value: "male", label: "남성향", hint: "남성 이용자 취향의 캐릭터를 먼저 보여 드려요" },
] as const;

export type PreferredGender = (typeof PREFERRED_GENDERS)[number]["value"];
