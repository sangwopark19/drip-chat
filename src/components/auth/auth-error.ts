/** Better Auth 오류 코드를 사용자 문구로 바꾼다. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "이메일 또는 비밀번호가 올바르지 않아요.",
  INVALID_EMAIL: "이메일 형식이 올바르지 않아요.",
  INVALID_PASSWORD: "비밀번호가 올바르지 않아요.",
  USER_ALREADY_EXISTS: "이미 가입된 이메일이에요. 로그인해 주세요.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "이미 가입된 이메일이에요. 다른 이메일을 사용해 주세요.",
  PASSWORD_TOO_SHORT: "비밀번호는 8자 이상이어야 해요.",
  PASSWORD_TOO_LONG: "비밀번호가 너무 길어요.",
  EMAIL_NOT_VERIFIED: "이메일 인증이 필요해요.",
  FAILED_TO_CREATE_USER: "가입 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
  PROVIDER_NOT_FOUND: "지원하지 않는 로그인 방식이에요.",
  INVALID_TOKEN: "링크가 올바르지 않거나 이미 사용됐어요. 다시 요청해 주세요.",
  TOKEN_EXPIRED: "링크의 유효 시간이 지났어요. 다시 요청해 주세요.",
  USER_NOT_FOUND: "계정을 찾을 수 없어요.",
  RESET_PASSWORD_DISABLED: "지금은 비밀번호 재설정을 사용할 수 없어요.",
  VERIFICATION_EMAIL_NOT_ENABLED: "지금은 인증 메일을 보낼 수 없어요.",
  EMAIL_ALREADY_VERIFIED: "이미 인증된 이메일이에요.",
  EMAIL_MISMATCH: "로그인한 계정의 이메일과 달라요.",
  CREDENTIAL_ACCOUNT_NOT_FOUND: "비밀번호가 설정되지 않은 계정이에요.",
  SESSION_EXPIRED: "보안을 위해 다시 로그인한 뒤 시도해 주세요.",
  SESSION_NOT_FRESH: "보안을 위해 다시 로그인한 뒤 시도해 주세요.",
  UNAUTHORIZED: "로그인이 필요해요.",
  INVALID_ORIGIN: "허용되지 않은 요청이에요. 페이지를 새로고침해 주세요.",
};

const HANGUL = /[가-힣]/;

export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined) {
  if (!error) return "알 수 없는 오류가 발생했어요.";
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.status === 429) return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
  // 서버 훅이 직접 던진 한국어 안내(예: 탈퇴 후 재가입 제한)는 그대로 보여 준다.
  if (error.message && HANGUL.test(error.message)) return error.message;
  return "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.";
}
