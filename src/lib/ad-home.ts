/** 같은 캠페인 내 지면 교체 전후를 구분하는 공개 표식이다. 실제 매체 지면은 광고 관리자에서 확인한다. */
export const TIKTOK_ONLY = "tiktok_only_1216";
export const TIKTOK_ONLY_SWITCH = "tiktok_only_1216_browser_switch";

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
