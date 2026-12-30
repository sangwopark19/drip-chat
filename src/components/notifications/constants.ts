import type { NotificationType } from "@/lib/notifications";

/* 알림 센터·공지 화면이 함께 쓰는 상수 (클라이언트에서도 import 가능) */

/**
 * 알림 센터 유형 필터. 공지는 같은 줄의 '공지' 칩(?tab=notice)이 맡으므로 여기에 두지 않는다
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

/** 공지 분류. 목록·상세에서는 색 배지 대신 회색 아이콘과 글자로 보인다 (notice-list.tsx). */
export const NOTICE_CATEGORIES: Record<string, { label: string }> = {
  notice: { label: "공지" },
  event: { label: "이벤트" },
  update: { label: "업데이트" },
  policy: { label: "정책" },
};

export function noticeCategory(value: string) {
  return NOTICE_CATEGORIES[value] ?? NOTICE_CATEGORIES.notice;
}
