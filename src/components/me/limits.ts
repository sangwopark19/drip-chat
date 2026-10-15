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

/** 기본 프로필 상세정보(캐릭터가 나를 인식하는 설명) */
export const PROFILE_DETAIL_MAX = 500;
/** 가입·생년월일 입력 최소 나이(만) */
export const MIN_SIGNUP_AGE = 14;
/** 성인 인증 기준 나이 (청소년보호법: 만 19세가 되는 해부터) */
export const ADULT_AGE = 19;
export const PERSONA_AGE_MAX = 20;

/** 프로필·페르소나 성별. ''는 비공개 */
export const GENDER_OPTIONS = [
  { value: "female", label: "여성" },
  { value: "male", label: "남성" },
  { value: "", label: "비공개" },
] as const;

export type GenderValue = (typeof GENDER_OPTIONS)[number]["value"];

export function genderLabel(value: string) {
  return GENDER_OPTIONS.find((g) => g.value === value)?.label ?? "비공개";
}

/** YYYY-MM-DD 문자열이 실제 달력 날짜인지 */
export function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** 만 나이. today는 YYYY-MM-DD (서버는 한국 날짜를 넘긴다) */
export function fullAge(birthDate: string, today: string) {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}
