/** next.config.ts에서 홈으로 연결하는 두 광고. 중복된 UTM(배열)은 어느 쪽으로도 해석하지 않는다. */
export function isChristmasAd(query: Record<string, string | string[] | undefined>) {
  return query.utm_medium === "paid_social" && (
    (query.utm_source === "x" && query.utm_campaign === "xmas26_card") ||
    (query.utm_source === "tiktok" && query.utm_campaign === "xmas26_carousel")
  );
}
