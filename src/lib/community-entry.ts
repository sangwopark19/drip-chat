/** 디시인사이드·아카라이브에 올리는 글의 유입 값. 글 주소에는 utm_source 하나만 붙인다. */
export const COMMUNITY_SOURCES = ["dc_yeo", "dc_ai", "dc_babe", "arca_yeo"] as const;
export type CommunitySource = (typeof COMMUNITY_SOURCES)[number];

/** 등록한 값이 하나만 있을 때 커뮤니티 유입으로 본다. 중복된 값(배열)이나 다른 utm이 섞인 주소는 광고·공유와 헷갈리지 않게 제외한다. */
export function communitySource(query: Record<string, unknown>): CommunitySource | null {
  if (["utm_medium", "utm_campaign", "utm_term", "utm_content"].some(key => query[key])) return null;
  return COMMUNITY_SOURCES.find(source => source === query.utm_source) ?? null;
}
