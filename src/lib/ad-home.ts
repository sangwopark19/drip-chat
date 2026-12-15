/** next.config.ts에서 홈으로 연결하는 두 광고. 중복된 UTM(배열)은 어느 쪽으로도 해석하지 않는다. */
export function isChristmasAd(query: Record<string, string | string[] | undefined>) {
  return query.utm_medium === "paid_social" && (
    (query.utm_source === "x" && query.utm_campaign === "xmas26_card") ||
    (query.utm_source === "tiktok" && query.utm_campaign === "xmas26_carousel")
  );
}

/** 웹뷰에서 서버 이동이 반영되지 않고 행사 문서를 열었을 때만 사용한다. 목적지는 항상 같은 사이트 홈이다. */
export function adHomeRecoveryPath(path: string, search: string) {
  if (path !== "/events/christmas-gift" || !search.startsWith("?")) return;
  const params = new URLSearchParams(search);
  const values: Record<string, string> = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
    const all = params.getAll(key);
    if (all.length !== 1) return;
    values[key] = all[0];
  }
  if (isChristmasAd(values)) return "/" + search;
}
