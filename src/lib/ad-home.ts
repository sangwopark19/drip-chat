import { creativeKey } from "./ads/creatives";
import { communitySource } from "./community-entry";
/** 같은 캠페인 내 지면 교체 전후를 구분하는 공개 표식이다. 실제 매체 지면은 광고 관리자에서 확인한다. */
export const TIKTOK_ONLY = "tiktok_only_1216";
export const TIKTOK_ONLY_SWITCH = "tiktok_only_1216_browser_switch";
export const TIKTOK_CREATIVES = {
  ugc_box_a: "선물상자 A · 배송",
  ugc_box_b: "선물상자 B · 반품",
} as const;
export type TikTokCreative = keyof typeof TIKTOK_CREATIVES;
export const BROWSER_SWITCH = "browser_switch";

/** next.config.ts에서 홈으로 연결하는 두 광고. 중복된 UTM(배열)은 어느 쪽으로도 해석하지 않는다. */
export function isChristmasAd(query: Record<string, string | string[] | undefined>) {
  return query.utm_medium === "paid_social" && (
    (query.utm_source === "x" && query.utm_campaign === "xmas26_card") ||
    (query.utm_source === "tiktok" && query.utm_campaign === "xmas26_carousel")
  );
}

/** 작품 상세로 바로 연결하는 유료 광고. 매체별로 공개한 캠페인 이름만 등록한다. */
const WORK_ADS: Record<string, readonly string[]> = {
  youtube: ["chae_xmas26_shorts"],
  postype: ["chae_xmas26_pop_a", "chae_xmas26_pop_b", "chae_xmas26_feed", "chae_xmas26_video"],
  instagram: ["areun_ig_dec26"],
};

export function isWorkAd(utm: Record<string, string | string[] | undefined>) {
  return utm.utm_medium === "paid_social" && typeof utm.utm_source === "string" && typeof utm.utm_campaign === "string"
    && Object.hasOwn(WORK_ADS, utm.utm_source) && WORK_ADS[utm.utm_source].includes(utm.utm_campaign);
}

/** 일반 공유는 생성기가 발행한 공개 코드 형식만 허용한다. 초대 코드나 임의의 ref는 넘기지 않는다. */
function shareCampaign(utm: Record<string, string>) {
  const { utm_source, utm_medium, utm_campaign, utm_content, ref } = utm;
  if (utm_campaign !== "scene_share" || typeof utm_content !== "string" || typeof utm_source !== "string") return;
  const parts = /^(own|cross|home|card|link)-([a-f0-9]{10})$/.exec(utm_content);
  if (!parts) return;
  if (!((utm_medium === "creator" && /^maker_[a-f0-9]{10}$/.test(utm_source)) ||
    (utm_medium === "owned" && utm_source === "areun") || (utm_medium === "share" && utm_source === "reader"))) return;
  const validRef = ref === `w-${parts[2]}-${parts[1]}`;
  return { utm_source, utm_medium, utm_campaign, utm_content, utm_term: BROWSER_SWITCH, ...(validRef ? { ref } : {}) };
}

/** 커뮤니티 글의 유입 값. 인증 브라우저를 바꿀 때 붙인 표식이 있어도 같은 글로 본다. */
export function communityCampaign(utm: Record<string, unknown>): Record<string, string> | undefined {
  const utm_source = communitySource(utm.utm_content === BROWSER_SWITCH ? { ...utm, utm_content: undefined } : utm);
  return utm_source ? { utm_source } : undefined;
}

/** 같은 브라우저에서 화면만 옮길 때 이어 붙일 유입 값. 등록한 커뮤니티·광고만 남기고 임의의 값과 클릭 ID는 버린다. */
export function registeredCampaign(query: Record<string, string | string[] | undefined>): Record<string, string> | undefined {
  const community = communitySource(query);
  if (community) return { utm_source: community };
  if (!isChristmasAd(query) && !isWorkAd(query)) return;
  const { utm_source, utm_medium, utm_campaign, utm_content } = query as Record<string, string>;
  const content = creativeKey(utm_source, utm_campaign, utm_content)
    ?? (utm_source === "tiktok" && utm_content === TIKTOK_ONLY ? TIKTOK_ONLY : undefined);
  return { utm_source, utm_medium, utm_campaign, ...(content ? { utm_content: content } : {}) };
}

/** 전환 주소에는 공개 캠페인과 등록된 소재만 넣는다. 원본 검색어·클릭 ID는 옮기지 않는다. */
export function browserCampaign(utm?: Record<string, string>) {
  if (!utm) return;
  if (!isChristmasAd(utm) && !isWorkAd(utm)) return communityCampaign(utm) ?? shareCampaign(utm);
  const { utm_source, utm_medium, utm_campaign, utm_content } = utm;
  const result: Record<string, string> = { utm_source, utm_medium, utm_campaign };
  const creative = creativeKey(utm_source, utm_campaign, utm_content);
  if (creative) {
    result.utm_content = creative;
    result.utm_term = BROWSER_SWITCH;
  } else if (utm_source === "tiktok" && (utm_content === TIKTOK_ONLY || utm_content === TIKTOK_ONLY_SWITCH)) {
    result.utm_content = TIKTOK_ONLY_SWITCH;
  }
  return result;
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
