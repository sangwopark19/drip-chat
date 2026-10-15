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
};

export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined) {
  if (!error) return "알 수 없는 오류가 발생했어요.";
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.status === 429) return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
  return "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.";
}
