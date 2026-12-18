// 심사용 이메일은 서버의 별도 로그인 경로에만 속한다. 웹 신규 가입·소셜 자동 생성과 재설정은 허용하지 않는다.
export function isReviewEmail(address: string) {
  return address.trim().toLowerCase().endsWith("@review.areun.ai");
}
