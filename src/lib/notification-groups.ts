/*
 * 알림 화면(/notifications) '내 알림' 목록의 날짜 묶음. 서울 날짜 기준으로 오늘·어제·이번 주(2~6일 전)·이전(7일 넘음)으로 나눈다.
 * 서버에서 묶음을 정해 클라이언트 목록에 넘긴다. 클라이언트가 다시 계산하면 자정 무렵 서버 HTML과 어긋날 수 있다.
 */

export const NOTIFICATION_GROUPS = [
  { key: "today", label: "오늘" },
  { key: "yesterday", label: "어제" },
  { key: "week", label: "이번 주" },
  { key: "earlier", label: "이전" },
] as const;

export type NotificationGroupKey = (typeof NOTIFICATION_GROUPS)[number]["key"];

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 서울 날짜로 1970-01-01부터 며칠째인지 */
function kstDayNumber(date: Date) {
  return Math.floor((date.getTime() + KST_OFFSET_MS) / DAY_MS);
}

/** 알림 시각이 어느 묶음인지. 시계 차이로 미래 시각이 와도 '오늘'로 본다. */
export function notificationGroupOf(createdAt: Date | string, now: Date): NotificationGroupKey {
  const days = kstDayNumber(now) - kstDayNumber(new Date(createdAt));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  return "earlier";
}

export function notificationGroupLabel(key: NotificationGroupKey) {
  return NOTIFICATION_GROUPS.find((g) => g.key === key)?.label ?? "";
}

/** 최신순 목록을 순서를 지킨 채 이어진 묶음으로 나눈다. 빈 묶음은 만들지 않는다. */
export function splitByGroup<T extends { group: NotificationGroupKey }>(items: T[]) {
  const groups: { key: NotificationGroupKey; label: string; items: T[] }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.key === item.group) last.items.push(item);
    else groups.push({ key: item.group, label: notificationGroupLabel(item.group), items: [item] });
  }
  return groups;
}
