/*
 * 신고 사유·대상과 정지 판정 (DB를 쓰지 않아 클라이언트 컴포넌트에서도 import할 수 있다).
 * 차단 조회처럼 DB가 필요한 함수는 lib/moderation.ts.
 */

/** 신고 유형 */
export const REPORT_REASONS = [
  { value: "minor_sexual", label: "미성년자 성적 묘사" },
  { value: "sexual", label: "음란·선정적인 내용" },
  { value: "violence", label: "폭력·자해 조장" },
  { value: "hate", label: "혐오·차별·괴롭힘" },
  { value: "copyright", label: "저작권·초상권 침해" },
  { value: "personal_info", label: "개인정보 노출" },
  { value: "spam", label: "스팸·광고" },
  { value: "other", label: "기타" },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]["value"];
export const REPORT_TARGETS = ["character", "comment", "message", "image", "user", "post", "post_comment"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_TARGET_LABEL: Record<ReportTarget, string> = {
  character: "캐릭터",
  comment: "댓글",
  message: "대화 메시지",
  image: "AI 이미지",
  user: "사용자",
  post: "게시글",
  post_comment: "게시글 댓글",
};

export function reportReasonLabel(value: string) {
  return REPORT_REASONS.find((r) => r.value === value)?.label ?? value;
}

/** 이용 정지 중인지 */
export function isSuspended(u: { suspendedUntil: Date | null } | null | undefined, now = new Date()) {
  return Boolean(u?.suspendedUntil && u.suspendedUntil > now);
}
