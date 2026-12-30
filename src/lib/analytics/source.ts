import { sql } from "drizzle-orm";

/*
 * 방문 한 건이 어디서 왔는지 한 가지로 정한다. 광고 앱은 이전 사이트를 거의 남기지 않으므로
 * 링크에 붙인 표식(utm)을 먼저 보고, 없을 때만 이전 사이트로 나눈다.
 */

export const SOURCES = {
  meta_ad: "메타 광고",
  youtube_ad: "유튜브 광고",
  tiktok_ad: "틱톡 광고",
  x_ad: "X 광고",
  other_ad: "그 밖의 광고",
  community: "커뮤니티 글",
  social: "SNS·유튜브 게시물",
  share: "작품 공유 링크",
  search: "검색",
  link: "그 밖의 홍보 링크",
  site: "다른 사이트",
  direct: "직접 방문·출처 모름",
} as const;
export type Source = keyof typeof SOURCES;
export const isAd = (source: Source) => source.endsWith("_ad");

const host = (domains: string) => sql`s.referrer_host ~ ${`(^|\\.)(${domains.replaceAll(".", "\\.")})$`}`;

/**
 * 틱톡이 광고를 대신 실은 다른 앱(TikTok Ad Network, 옛 Pangle)에서 열린 방문. 별칭은 s.
 * 2026-12-15~16에 온 브라우저 대부분이 아무것도 누르지 않고 몇 초 만에 닫혀 방문자 수에 넣지 않는다.
 * 가입 연결과 광고 상세의 '제휴 앱' 줄에는 남긴다.
 */
export const affiliateVisit = sql`(s.utm_source = 'tiktok' and s.utm_medium = 'paid_social' and ${host("pangleglobal.com")})`;

/** analytics_sessions의 별칭은 s. 인증·결제를 마치고 돌아온 방문은 새 유입이 아니라 출처 모름으로 둔다. */
export const visitSource = sql`case
  when s.utm_medium = 'paid_social' or s.utm_medium in ('cpc','ppc','paid','display') then
    case when s.utm_source in ('instagram','facebook','meta') then 'meta_ad' when s.utm_source = 'youtube' then 'youtube_ad'
      when s.utm_source = 'tiktok' then 'tiktok_ad' when s.utm_source in ('x','twitter') then 'x_ad' else 'other_ad' end
  when s.utm_source ~ '^(dc|arca)_' then 'community'
  when s.utm_medium in ('share','creator','owned') then 'share'
  when s.utm_source in ('instagram','facebook','youtube','tiktok','x','twitter','threads','discord') then 'social'
  when s.utm_source <> '' then 'link'
  when ${host("dcinside.com|arca.live")} then 'community'
  when ${host("instagram.com|facebook.com|youtube.com|youtu.be|tiktok.com|x.com|twitter.com|threads.net|threads.com|discord.com")}
    or s.referrer_host = 't.co' then 'social'
  when ${host("accounts.google.com|accounts.kakao.com|kauth.kakao.com|appleid.apple.com|tosspayments.com|toss.im|kakaopay.com|firstpay.co.kr|areun.ai|drip-chat.vercel.app")} then 'direct'
  when s.referrer_host ~ '^google\\.[a-z.]+$' or s.referrer_host in ('naver.com','m.naver.com','daum.net','m.daum.net')
    or ${host("search.naver.com|search.daum.net|bing.com|search.yahoo.com|search.yahoo.co.jp|duckduckgo.com|search.zum.com|search.brave.com|ecosia.org")} then 'search'
  when s.referrer_host <> '' then 'site'
  else 'direct' end`;
