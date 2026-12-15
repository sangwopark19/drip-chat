/** 응답이 없을 때에도 입력을 유지하고 같은 화면에서 다시 제출할 수 있어야 한다. */
export const AUTH_TIMEOUT_MS = 20_000;
export const NETWORK_ERROR = "요청 결과를 확인하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.";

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
  DISALLOWED_USERAGENT: "이 앱에서는 Google 로그인을 사용할 수 없어요. 외부 브라우저에서 열거나 이메일로 계속해 주세요.",
  ACCESS_DENIED: "간편 로그인을 취소했어요. 원할 때 다시 시도해 주세요.",
  STATE_MISMATCH: "로그인 요청이 만료됐거나 다른 창에서 시작됐어요. 여기서 다시 시도해 주세요.",
  STATE_NOT_FOUND: "로그인 요청을 확인하지 못했어요. 여기서 다시 시도해 주세요.",
  STATE_INVALID: "로그인 요청이 만료됐어요. 다시 시도해 주세요.",
  SIGNUP_DISABLED: "간편로그인을 다시 시작해 주세요.",
  SOCIAL_SIGNUP_RETRY: "가입을 마치지 못했어요. 간편 로그인을 다시 시작해 주세요.",
  SOCIAL_SIGNUP_EXPIRED: "가입을 이어갈 시간이 지났어요. 간편로그인을 다시 시작해 주세요.",
  SOCIAL_CONSENT_REQUIRED: "필수 항목에 모두 동의한 뒤 간편 가입을 진행해 주세요.",
  ACCOUNT_NOT_LINKED: "같은 이메일의 계정이 있어요. 기존 방식으로 로그인한 뒤 설정 → 계정에서 간편 로그인을 연결해 주세요.",
  KAKAO_EMAIL_UNVERIFIED: "카카오계정에서 이메일 인증을 마친 뒤 다시 시도해 주세요.",
  TIMEOUT: "간편 로그인 시간이 지났어요. 다시 시도해 주세요.",
  INVALID_CODE: "인증을 완료하지 못했어요. 간편 로그인을 다시 시작해 주세요.",
  EMAIL_NOT_FOUND: "로그인 서비스에서 이메일을 받지 못했어요. 이메일 제공에 동의한 뒤 다시 시도해 주세요.",
  EMAIL_DOES_NOT_MATCH: "현재 계정과 같은 이메일을 사용해 주세요. Apple은 '나의 이메일 공유'를 선택해 주세요.",
  ACCOUNT_ALREADY_LINKED_TO_DIFFERENT_USER: "이미 다른 아른 계정에 연결된 로그인 정보예요.",
  ACCOUNT_SUSPENDED: "이용이 정지된 계정이에요. 고객센터로 문의해 주세요.",
  REJOIN_BLOCKED: "탈퇴 후 재가입 제한 기간이에요. 기간이 지난 뒤 다시 가입해 주세요.",
  UNABLE_TO_GET_USER_INFO: "로그인 서비스에서 계정 정보를 확인하지 못했어요. 다시 시도해 주세요.",
  UNABLE_TO_LINK_ACCOUNT: "계정을 연결하지 못했어요. 기존 방식으로 다시 로그인한 뒤 시도해 주세요.",
};

/** 간편가입 오류를 주소로 넘길 때에는 알려진 코드만 허용한다. */
export function socialErrorCode(value?: string) {
  const code = value?.toUpperCase();
  return code && Object.hasOwn(MESSAGES, code) ? code : "SOCIAL_SIGNUP_RETRY";
}

const HANGUL = /[가-힣]/;

export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined) {
  if (!error) return NETWORK_ERROR;
  // 이메일 로그인에서는 서버가 준 정지 기간·사유를 유지한다. OAuth URL에서는 코드만 넘긴다.
  if (["ACCOUNT_SUSPENDED", "REJOIN_BLOCKED"].includes(error.code ?? "") && error.message && HANGUL.test(error.message)) return error.message;
  if (error.code && MESSAGES[error.code.toUpperCase()]) return MESSAGES[error.code.toUpperCase()];
  if (error.status === 429) return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
  // 서버 훅이 직접 던진 한국어 안내(예: 탈퇴 후 재가입 제한)는 그대로 보여 준다.
  if (error.message && HANGUL.test(error.message)) return error.message;
  return "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.";
}
