import type { NotificationType } from "@/lib/notifications";

/* 알림 센터·공지 화면이 함께 쓰는 상수 (클라이언트에서도 import 가능) */

/**
 * 알림 센터 유형 필터. 공지는 위쪽 '공지' 탭이 맡으므로 칩을 두지 않는다
 * (공지 유형 알림은 '전체'에 나온다. 예전 ?filter=notice 주소는 '전체'로 열린다).
 */
export const NOTIFICATION_FILTERS = [
  { value: "all", label: "전체", types: null },
  { value: "creator", label: "소식", types: ["creator"] },
  { value: "reaction", label: "반응", types: ["like", "comment", "follow", "donation"] },
  { value: "reward", label: "보상", types: ["reward"] },
  { value: "system", label: "계정", types: ["system"] },
] as const satisfies readonly { value: string; label: string; types: readonly NotificationType[] | null }[];

export type NotificationFilter = (typeof NOTIFICATION_FILTERS)[number]["value"];

export function parseNotificationFilter(value: string | string[] | undefined): NotificationFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  return NOTIFICATION_FILTERS.some((f) => f.value === raw) ? (raw as NotificationFilter) : "all";
}

export const NOTICE_CATEGORIES: Record<string, { label: string; className: string }> = {
  notice: { label: "공지", className: "bg-primary/15 text-primary" },
  event: { label: "이벤트", className: "bg-pink-500/15 text-pink-300" },
  update: { label: "업데이트", className: "bg-sky-500/15 text-sky-300" },
  policy: { label: "정책", className: "bg-amber-500/15 text-amber-300" },
};

export function noticeCategory(value: string) {
  return NOTICE_CATEGORIES[value] ?? NOTICE_CATEGORIES.notice;
}
