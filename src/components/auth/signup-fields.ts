import { regexes } from "zod/mini";
import { NICKNAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { parseSignupConsents, type SignupConsents } from "@/lib/social-auth-shared";

export type SignupFields = { name: string; email: string; password: string; consents: SignupConsents };

export function validateSignup(fields: SignupFields) {
  const errors: Partial<Record<keyof SignupFields, string>> = {};
  const name = fields.name.trim();
  if (!name) errors.name = "닉네임을 입력해 주세요.";
  else if (name.length > NICKNAME_MAX) errors.name = `닉네임은 ${NICKNAME_MAX}자까지 쓸 수 있어요.`;
  // Better Auth가 가입 요청에 쓰는 z.email()과 같은 규칙.
  if (!regexes.email.test(fields.email.trim())) errors.email = "올바른 이메일을 입력해 주세요.";
  if (fields.password.length < PASSWORD_MIN) errors.password = `비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`;
  else if (fields.password.length > PASSWORD_MAX) errors.password = `비밀번호는 ${PASSWORD_MAX}자까지 쓸 수 있어요.`;
  if (!parseSignupConsents(fields.consents)) errors.consents = "필수 항목에 모두 동의해야 가입할 수 있어요.";
  return errors;
}

/** 일괄 선택은 필수 세 항목만 바꾼다. 마케팅 수신을 해제하면 야간 수신도 해제한다. */
export function changeConsent(previous: SignupConsents, key: keyof SignupConsents | "required", checked: boolean): SignupConsents {
  if (key === "required") return { ...previous, age: checked, terms: checked, privacy: checked };
  if (key === "marketing" && !checked) return { ...previous, marketing: false, night: false };
  return { ...previous, [key]: checked };
}
