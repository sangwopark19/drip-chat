import { fullAge, isValidDate } from "@/components/me/limits";

/*
 * 성인 인증(휴대폰 본인확인) 규칙. 서버·화면이 함께 쓰는 순수 함수만 둔다.
 * 근거: 청소년보호법 제16조(나이·본인 확인), 시행령 제17조제1항(확인 수단)·제2항(확인 후 1년까지 회원 확인으로 갈음).
 */

/** 성인 판정 나이(만 나이, 생일 기준). 민법 성년과 같아 미성년자 결제 취소 문제도 함께 피한다 */
export const ADULT_MIN_AGE = 19;

/** 성인 인증 유효 기간(개월). 지나면 다시 본인확인한다 */
export const ADULT_VERIFICATION_MONTHS = 12;

/** 만료 며칠 전부터 다시 인증할 수 있는지(그 전에는 이미 인증됨으로 막는다) */
export const REVERIFY_WINDOW_DAYS = 30;

/** 본인확인 요청이 유효한 시간. 이 안에 업체 창에서 돌아와야 한다 */
export const IDENTITY_REQUEST_TTL_MS = 10 * 60 * 1000;

/** 만료 알림을 보내는 날(만료 n일 전) */
export const EXPIRY_REMINDER_DAYS = [30, 7] as const;

const DAY_MS = 86_400_000;

/**
 * 성인 인증이 끝나는 시각: 확인 시각 + 12개월(UTC). 다음 해에 그날이 없으면 그달 말일로 맞춘다
 * (2024-02-29 → 2025-02-28). Postgres `(t at time zone 'UTC' + interval '1 year') at time zone 'UTC'`와 같은 값이다(lib/identity/sql.ts).
 */
export function adultVerificationExpiresAt(verifiedAt: Date) {
  const expires = new Date(verifiedAt.getTime());
  const day = expires.getUTCDate();
  expires.setUTCDate(1);
  expires.setUTCMonth(expires.getUTCMonth() + ADULT_VERIFICATION_MONTHS);
  const lastDay = new Date(Date.UTC(expires.getUTCFullYear(), expires.getUTCMonth() + 1, 0)).getUTCDate();
  expires.setUTCDate(Math.min(day, lastDay));
  return expires;
}

/** 지금 성인으로 볼 수 있는지: 휴대폰 본인확인 후 1년 안 */
export function isAdultVerificationValid(verifiedAt: Date | null | undefined, now = new Date()) {
  return Boolean(verifiedAt && adultVerificationExpiresAt(verifiedAt).getTime() > now.getTime());
}

/** 본인확인을 새로 시작할 수 있는지: 인증 전, 만료 뒤, 만료 30일 전부터 */
export function canStartAdultVerification(verifiedAt: Date | null | undefined, now = new Date()) {
  if (!verifiedAt) return true;
  return adultVerificationExpiresAt(verifiedAt).getTime() - now.getTime() <= REVERIFY_WINDOW_DAYS * DAY_MS;
}

/** 업체 생년월일(YYYYMMDD 또는 YYYY-MM-DD)을 YYYY-MM-DD로. 달력에 없는 날짜면 null */
export function normalizeBirthDate(raw: string | null | undefined) {
  const value = (raw ?? "").trim();
  const date = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value;
  return isValidDate(date) ? date : null;
}

/** 생년월일 기준 만 19세 이상인지. today는 한국 날짜(YYYY-MM-DD) */
export function isAdultByBirthDate(birthDate: string, today: string) {
  return fullAge(birthDate, today) >= ADULT_MIN_AGE;
}

export type VerificationOutcome = "verified" | "minor" | "duplicate" | "mismatch";

/**
 * 본인확인 결과를 이 계정에 반영할지 정한다.
 * - minor: 만 19세 미만
 * - mismatch: 이 계정이 예전에 같은 업체로 인증한 명의와 다름(계정 대여·양도 차단)
 * - duplicate: 같은 명의로 성인 인증한 다른 계정이 있음(한 사람 한 계정)
 */
export function decideVerificationOutcome(input: {
  birthDate: string;
  today: string;
  identityHash: string;
  provider: string;
  account: { identityHash: string | null; identityProvider: string | null };
  /** 같은 identityHash를 가진 다른 계정이 있는지 */
  takenByOther: boolean;
}): VerificationOutcome {
  if (!isAdultByBirthDate(input.birthDate, input.today)) return "minor";
  const { account } = input;
  if (account.identityHash && account.identityProvider === input.provider && account.identityHash !== input.identityHash) {
    return "mismatch";
  }
  if (input.takenByOther) return "duplicate";
  return "verified";
}

/** 결과 화면에 쓰는 상태 값(콜백이 ?verify=로 넘긴다) */
export const VERIFY_RESULTS = ["verified", "minor", "duplicate", "mismatch", "cancelled", "failed", "expired"] as const;
export type VerifyResult = (typeof VERIFY_RESULTS)[number];

export const VERIFY_RESULT_MESSAGES: Record<VerifyResult, { title: string; body: string; tone: "success" | "error" }> = {
  verified: { title: "성인 인증을 마쳤어요", body: "1년 동안 성인 콘텐츠를 이용할 수 있어요. 만료 전에 알림으로 알려 드릴게요.", tone: "success" },
  minor: { title: "만 19세 이상만 성인 인증을 할 수 있어요", body: "본인확인 결과 만 19세 미만으로 확인됐어요.", tone: "error" },
  duplicate: {
    title: "같은 명의로 성인 인증한 다른 계정이 있어요",
    body: "한 사람은 한 계정만 성인 인증할 수 있어요. 예전에 쓰던 계정으로 로그인해 주세요.",
    tone: "error",
  },
  mismatch: {
    title: "처음 인증한 명의와 달라요",
    body: "이 계정은 처음 성인 인증한 본인 명의로만 다시 인증할 수 있어요.",
    tone: "error",
  },
  cancelled: { title: "본인확인을 취소했어요", body: "성인 인증을 하려면 휴대폰 본인확인을 처음부터 다시 해 주세요.", tone: "error" },
  failed: { title: "본인확인을 마치지 못했어요", body: "본인확인 창에서 끝까지 진행했는지 확인한 뒤 다시 시도해 주세요.", tone: "error" },
  expired: { title: "본인확인 시간이 지났어요", body: "10분 안에 끝내야 해요. 처음부터 다시 시도해 주세요.", tone: "error" },
};
