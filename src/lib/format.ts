/** 12,345 → 1.2만, 1,234 → 1.2천 */
export function compactNumber(n: number) {
  if (n >= 100_000_000) return `${trim(n / 100_000_000)}억`;
  if (n >= 10_000) return `${trim(n / 10_000)}만`;
  if (n >= 1_000) return `${trim(n / 1_000)}천`;
  return String(n);
}

function trim(v: number) {
  return v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, "");
}

export function isNew(publishedAt: Date | string | null, days = 7) {
  if (!publishedAt) return false;
  return Date.now() - new Date(publishedAt).getTime() < days * 86_400_000;
}

export function relativeTime(date: Date | string) {
  const diff = Date.now() - new Date(date).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}일 전`;
  return new Date(date).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
}

export function formatDate(date: Date | string | null) {
  if (!date) return "-";
  // 서버(UTC)와 브라우저에서 같은 날짜가 나오도록 서울 시간대로 고정한다.
  return new Date(date)
    .toLocaleDateString("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Seoul" })
    .replaceAll(" ", "");
}
