/** 상점 화면 공용 표시 함수 (서버·클라이언트 공용, 한국 시간 기준) */

const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dateOnly = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
const monthDay = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" });

export const formatDateTime = (d: Date | string) => dateTime.format(new Date(d));
export const formatDay = (d: Date | string) => dateOnly.format(new Date(d)).replaceAll(" ", "");
export const formatMonthDay = (d: Date | string) => monthDay.format(new Date(d));
export const won = (n: number) => `₩${n.toLocaleString("ko-KR")}`;

/** 남은 시간(ms): "3일 4시간", "5시간 20분", "12분" */
export function formatDuration(ms: number) {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  if (days > 0) return hours > 0 ? `${days}일 ${hours}시간` : `${days}일`;
  if (hours > 0) return `${hours}시간 ${min % 60}분`;
  return `${Math.max(1, min)}분`;
}
