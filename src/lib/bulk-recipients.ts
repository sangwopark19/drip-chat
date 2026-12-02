/** 관리자 일괄 지급(lib/actions/admin-users.ts grantPointsBulk)의 받을 사람 목록. 화면과 서버가 같이 쓴다. */

/** 한 번에 지급할 수 있는 최대 인원 (클로즈베타 1기 150명 + 제작자 초대 테스터) */
export const BULK_GRANT_MAX = 1000;

/** 이메일·사용자 ID를 줄바꿈·쉼표·공백으로 나누고 중복을 뺀다. 이메일은 소문자로 맞춘다 */
export function parseRecipients(text: string) {
  const items = [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
  const emails = [...new Set(items.filter((s) => s.includes("@")).map((s) => s.toLowerCase()))];
  const ids = items.filter((s) => !s.includes("@"));
  return { items, emails, ids };
}
