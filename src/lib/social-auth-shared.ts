import { NICKNAME_MAX } from "./config";

export const KAKAO_LOGIN_SCOPE = "account_email,profile_nickname";
export const SOCIAL_PROVIDERS = ["kakao", "google", "apple"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];
export type SocialProviderAvailability = Record<SocialProvider, boolean>;
export const SOCIAL_PROVIDER_LABELS: Record<SocialProvider, string> = { kakao: "카카오", google: "Google", apple: "Apple" };

export type SignupConsents = { age: boolean; terms: boolean; privacy: boolean; marketing: boolean; night: boolean };
export const EMPTY_CONSENTS: SignupConsents = { age: false, terms: false, privacy: false, marketing: false, night: false };
export const REQUIRED_CONSENTS = ["age", "terms", "privacy"] as const;

/** OAuth 시작 요청에서 받은 동의를 검증한다. 문자열 "true"와 임의의 참 같은 값은 받지 않는다. */
export function parseSignupConsents(value: unknown): SignupConsents | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  if (REQUIRED_CONSENTS.some((key) => input[key] !== true)) return null;
  return { age: true, terms: true, privacy: true, marketing: input.marketing === true, night: input.marketing === true && input.night === true };
}

export function isSocialProvider(value: unknown): value is SocialProvider {
  return SOCIAL_PROVIDERS.some((provider) => provider === value);
}

/** 제공자의 긴 이름·이름 미제공(Apple 재동의 등) 때문에 가입이 실패하지 않게 한다. */
export function socialNickname(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  // UTF-16 길이를 쓰는 기존 프로필 검증과 맞추되, 이모지의 surrogate pair를 자르지 않는다.
  let result = "";
  for (const character of name) {
    if (result.length + character.length > NICKNAME_MAX) break;
    result += character;
  }
  return result || "아른친구";
}

export function getSocialProviderAvailability(env: Record<string, string | undefined>): SocialProviderAvailability {
  const has = (...keys: string[]) => keys.every((key) => Boolean(env[key]?.trim()));
  return {
    kakao: has("KAKAO_CLIENT_ID", "KAKAO_CLIENT_SECRET"),
    google: has("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"),
    apple: has("APPLE_CLIENT_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"),
  };
}
