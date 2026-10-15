/** 관리자 화면 표시용 형식 (KST 고정, 서버·클라이언트 공용) */

const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dateOnly = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 2026. 10. 15. 14:03 → 2026.10.15 14:03 */
export function formatDateTime(value: Date | string | null | undefined) {
  if (!value) return "-";
  return dateTime.format(new Date(value)).replace(/\.\s*/g, ".").replace(/\.(\d{2}:)/, " $1").replace(/\.$/, "");
}

export function formatDay(value: Date | string | null | undefined) {
  if (!value) return "-";
  return dateOnly.format(new Date(value)).replace(/\.\s*/g, ".").replace(/\.$/, "");
}

export const num = (n: number) => n.toLocaleString("ko-KR");

export function percent(part: number, total: number) {
  if (!total) return "-";
  return `${Math.round((part / total) * 100)}%`;
}

/** datetime-local 입력값(브라우저 시간대) ↔ ISO */
export function toLocalInput(value: Date | string | null | undefined) {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
