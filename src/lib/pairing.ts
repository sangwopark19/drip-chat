/*
 * 관계 장르(커플링). 2026-10 BL·HL 여성향 전문으로 바꾸며 타깃 성별(전체·여성향·남성향) 대신 쓴다.
 * 2026-11 GL(여여 커플링)을 더했다(레즈비언 관객 대상 공연 광고와 GL 제작자 섭외).
 * 서버·클라이언트 공용 (DB 접근 없음).
 */

/**
 * 캐릭터 관계 장르.
 * - hl: 남녀 커플링, bl: 남남 커플링, gl: 여여 커플링
 * - both: 대화하는 사람이 자기 성별로 즐기는 캐릭터(BL·HL 모두)
 * - none: 커플링이 없는 이야기(일상·시뮬레이션 등)
 * 빈 문자열은 아직 고르지 않은 초안이다(등록할 때 골라야 한다).
 */
export const PAIRINGS = ["hl", "bl", "gl", "both", "none"] as const;
export type Pairing = (typeof PAIRINGS)[number];

export const PAIRING_OPTIONS: { value: Pairing; label: string; description: string }[] = [
  { value: "hl", label: "HL", description: "남녀 커플링. 대화하는 사람은 여성으로 그려져요." },
  { value: "bl", label: "BL", description: "남남 커플링. 대화하는 사람은 남성으로 그려져요." },
  { value: "gl", label: "GL", description: "여여 커플링. 대화하는 사람은 여성으로 그려져요." },
  { value: "both", label: "BL·HL 모두", description: "대화하는 사람이 고른 페르소나 성별을 따라가요." },
  { value: "none", label: "커플링 없음", description: "일상·시뮬레이션처럼 연애가 중심이 아닌 이야기예요." },
];

/** 홈 추천·랭킹·랜덤에서 고르는 필터. all은 거르지 않는다 */
export const PAIRING_FILTERS = ["all", "bl", "hl", "gl"] as const;
export type PairingFilter = (typeof PAIRING_FILTERS)[number];

export const PAIRING_FILTER_OPTIONS: { value: PairingFilter; label: string; hint: string }[] = [
  { value: "all", label: "전체", hint: "BL·HL·GL 캐릭터를 고르게 추천해요" },
  { value: "bl", label: "BL", hint: "남자와 남자의 이야기를 먼저 보여 드려요" },
  { value: "hl", label: "HL", hint: "남자와 여자의 이야기를 먼저 보여 드려요" },
  { value: "gl", label: "GL", hint: "여자와 여자의 이야기를 먼저 보여 드려요" },
];

/** 홈 추천 관계 장르 쿠키 (all | bl | hl | gl). 계정 설정보다 앞선다 */
export const PAIRING_COOKIE = "drip_pairing";

/** 브라우저에서만 부른다 (홈 선택·설정 저장이 같은 값을 쓰도록) */
export function writePairingCookie(value: PairingFilter) {
  document.cookie = `${PAIRING_COOKIE}=${value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

export function isPairing(value: string): value is Pairing {
  return (PAIRINGS as readonly string[]).includes(value);
}

/** BL·GL 카테고리 id (scripts/seed-data.ts) */
export const BL_CATEGORY_ID = "bl";
export const GL_CATEGORY_ID = "gl";

/**
 * 제작 화면에서 관계 장르를 고르지 않게 되며(2026-10-30 투킷 제작 화면 이전) 저장할 때 카테고리·해시태그로 계산한다.
 * BL 카테고리이거나 #BL 태그가 있으면 BL, #HL 태그가 있으면 HL, 둘 다면 BL·HL 모두다.
 * BL·HL 표시가 없고 GL 카테고리이거나 #GL 태그가 있으면 GL, 아무 표시도 없으면 커플링 없음. 태그는 대소문자를 가리지 않는다.
 * GL 표시가 BL·HL 표시와 함께 있으면 BL·HL 규칙을 따른다. 다른 플랫폼에서는 #GL을 'GL로도 즐길 수 있다'는 겸용 표지로
 * #HL과 함께 다는 일이 많고(제타 조사, 2026-11), GL 지원 전에 저장된 캐릭터의 관계 장르도 그대로 두기 위해서다.
 */
export function pairingFromTaxonomy(categoryId: string | null | undefined, tags: readonly string[]): Pairing {
  const names = new Set(tags.map((t) => t.trim().toLowerCase()));
  const bl = categoryId === BL_CATEGORY_ID || names.has("bl");
  const hl = names.has("hl");
  const gl = categoryId === GL_CATEGORY_ID || names.has("gl");
  if (bl && hl) return "both";
  if (bl) return "bl";
  if (hl) return "hl";
  if (gl) return "gl";
  return "none";
}

function isPairingFilter(value: string | null | undefined): value is PairingFilter {
  return PAIRING_FILTERS.some((filter) => filter === value);
}

export function pairingFilterOf(value: string | null | undefined): PairingFilter {
  return isPairingFilter(value) ? value : "all";
}

/** 홈·랜덤의 추천 관계 장르: 쿠키에 고른 값이 있으면 그것, 없으면 계정 설정 */
export function resolvePairingFilter(cookieValue: string | undefined, preferred: string | undefined): PairingFilter {
  return isPairingFilter(cookieValue) ? cookieValue : pairingFilterOf(preferred);
}

/** 쿠키의 '전체'는 직접 선택한 값이다. 쿠키가 없어도 계정에 특정 장르를 설정했다면 다시 묻지 않는다. */
export function shouldAskPairing(cookieValue: string | undefined, preferred: string | undefined): boolean {
  return !isPairingFilter(cookieValue) && pairingFilterOf(preferred) === "all";
}

/** 이 필터에 보일 캐릭터 관계 장르. all이면 거르지 않는다(null) */
export function pairingsFor(filter: string | undefined): Pairing[] | null {
  if (filter === "bl") return ["bl", "both"];
  if (filter === "hl") return ["hl", "both"];
  if (filter === "gl") return ["gl"];
  return null;
}

/**
 * 홈·추천·랜덤에서 고른 관계 장르(선호). 탐색 탭의 장르 필터(pairingsFor)와 달리 거르지 않고 순서로 쓴다.
 * - preferred: 먼저 보여 줄 관계 장르
 * - excluded: 보여 주지 않을 관계 장르. 다른 커플링이 분명한 작품만 뺀다
 * 커플링 표시가 없는 작품(none, 제작자가 #BL·#HL·#GL을 달지 않은 작품 포함)은 고른 장르 작품 뒤에 보인다.
 * 2026-12 정식 오픈 전 확인: 제작자 작품이 모두 none이라 장르를 고른 사람의 홈에 하나도 보이지 않았다.
 * all이거나 모르는 값이면 null(거르지도 순서를 바꾸지도 않는다).
 */
export function pairingPreferenceOf(filter: string | undefined): { preferred: Pairing[]; excluded: Pairing[] } | null {
  if (filter === "bl") return { preferred: ["bl", "both"], excluded: ["hl", "gl"] };
  if (filter === "hl") return { preferred: ["hl", "both"], excluded: ["bl", "gl"] };
  // GL을 고른 사람은 여성 페르소나라 BL·HL 모두 작품도 HL로 그려진다
  if (filter === "gl") return { preferred: ["gl"], excluded: ["bl", "hl", "both"] };
  return null;
}

export type PairingBadgeLabel = "BL" | "HL" | "GL";

/** 카드·상세에 붙일 짧은 표시. 커플링이 없거나 고르지 않았으면 빈 배열 */
export function pairingBadges(pairing: string): PairingBadgeLabel[] {
  if (pairing === "bl") return ["BL"];
  if (pairing === "hl") return ["HL"];
  if (pairing === "gl") return ["GL"];
  if (pairing === "both") return ["BL", "HL"];
  return [];
}

/** 표시를 눌렀을 때 가는 탐색 탭 */
export const PAIRING_BADGE_HREF: Record<PairingBadgeLabel, string> = { BL: "/bl", HL: "/hl", GL: "/gl" };

/** 대화를 시작할 때 고를 페르소나 성별. BL은 남성, HL·GL은 여성, 나머지는 정하지 않는다 */
export function personaGenderFor(pairing: string): "male" | "female" | null {
  if (pairing === "bl") return "male";
  if (pairing === "hl" || pairing === "gl") return "female";
  return null;
}

/**
 * 제작자가 고른 장르를 기존 저장 규칙에 맞는 태그로 바꾼다.
 * 카테고리 자체가 커플링을 정하는 경우에는 카테고리를 몰래 바꾸거나 충돌하는 태그를 덧붙이지 않는다.
 */
export function tagsForPairing(categoryId: string | null, tags: readonly string[], next: Pairing): string[] | null {
  if (categoryId === BL_CATEGORY_ID && next !== "bl" && next !== "both") return null;
  if (categoryId === GL_CATEGORY_ID && next !== "gl") return null;
  const labels = pairingBadges(next).filter(label => label.toLowerCase() !== categoryId);
  const other = tags.filter(tag => !/^(bl|hl|gl)$/i.test(tag.trim()));
  return [...other, ...labels];
}
