/** 대화 내용은 읽지 않는다. 사용자가 고른 다음 행동의 종류만 방에 저장한다. */
export const RESUME_HINTS = ["continue", "ask", "choose", "promise"] as const;
export type ResumeHint = (typeof RESUME_HINTS)[number];

export const RESUME_LABELS: Record<ResumeHint, string> = {
  continue: "지난 장면 이어가기",
  ask: "더 물어보기",
  choose: "다음 선택하기",
  promise: "약속 확인하기",
};

export function resumeLabel(value?: string | null) {
  return value && Object.hasOwn(RESUME_LABELS, value) ? RESUME_LABELS[value as ResumeHint] : null;
}
