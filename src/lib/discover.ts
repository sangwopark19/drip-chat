/*
 * 탐색 화면(홈 섹션·탐색 탭) 공용 규칙. 서버·클라이언트 공용 (DB 접근 없음).
 */

/** 급상승 신작: 공개한 지 이 시간이 지나지 않은 작품 */
export const RISING_PUBLISHED_HOURS = 96;
/** 급상승 신작 후보: 최근 하루 대화량 상위 이만큼에서 섞어 고른다 */
export const RISING_POOL_SIZE = 30;
/** 오늘 신작 탭: 공개한 지 이 시간이 지나지 않은 작품 */
export const TODAY_NEW_HOURS = 24;
/** 홈의 신작: 공개한 지 이 날수가 지나지 않은 작품. 신작 부스트에 자동으로 들어가고 첫 화면의 빈자리를 먼저 받는다 */
export const FRESH_DAYS = 7;
/** 홈 첫 화면의 신작 자리를 받는 최소 완성도 (lib/queries/home-picks.ts) */
export const FRESH_MIN_QUALITY = 70;
/** 홈 전체와 각 필터에서 한 번에 여는 최대 표지 수 */
export const HOME_PAGE_SIZE = 12;
/** 급상승 신작·오늘의 남주 섹션 카드 수 */
export const HOME_PICK_SIZE = 10;
/** 운영자가 구성한 홈 섹션은 카드가 이만큼 모이지 않으면 숨긴다 (카드 한두 장짜리 줄이 빈 서비스처럼 보이지 않게) */
export const HOME_SECTION_MIN_ITEMS = 3;

/**
 * 대화 수(홈·랭킹 순서와 카드 수치)에 세는 사람인지. 제작자 본인과 운영 계정(관리자)은 세지 않는다.
 * 2026-12 정식 오픈 전 확인: 표시 대화 수 대부분이 제작자 본인·운영 계정의 대화였다(서도윤 39회 중 37회가 제작자).
 */
export function countsTowardChatStats(actor: { id: string; role: string }, creatorId: string) {
  return actor.id !== creatorId && actor.role !== "admin";
}

const KST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

/** 한국 시간 오늘 0시 (오늘의 남주 집계 시작) */
export function kstDayStart(now = new Date()) {
  const kst = now.getTime() + KST_OFFSET_MS;
  return new Date(kst - (kst % DAY_MS) - KST_OFFSET_MS);
}

/**
 * 급상승 신작: 대화량순 후보 중 최근 하루 대화가 있는 작품만 남겨 섞은 뒤 size개.
 * 대화가 없는 신작은 '방금 올라온 캐릭터' 같은 섹션에 맡기고, 후보가 없으면 빈 배열(섹션을 숨긴다).
 */
export function pickRising<T extends { score: number }>(ranked: T[], size = HOME_PICK_SIZE, random = Math.random): T[] {
  const pool = ranked.filter((c) => c.score > 0);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, size);
}

// ── 탐색 탭 ─────────────────────────────────────────────────────────────

export type DiscoverTab = {
  href: string;
  label: string;
  /** 이 경로(앞부분 일치)에서도 활성으로 표시한다 */
  match?: string[];
  adult?: boolean;
  /** 운영자가 고정한 이벤트 태그 탭 */
  event?: boolean;
};

/** 탐색 탭 주소별로 지금 볼 수 있는 공개작 수. 세지 않는 탭(추천·랭킹·카테고리·태그·성인·고정)은 들어 있지 않다 */
export type TabCounts = Readonly<Record<string, number>>;

const BASE_TABS: DiscoverTab[] = [
  { href: "/", label: "홈" },
  { href: "/bl", label: "BL" },
  { href: "/hl", label: "HL" },
  { href: "/gl", label: "GL" },
  { href: "/romance", label: "로맨스" },
  { href: "/ranking", label: "랭킹" },
  { href: "/new", label: "신작" },
  { href: "/today", label: "오늘 신작" },
  { href: "/drip-only", label: "아른 온리" },
  { href: "/official", label: "공식" },
  { href: "/categories", label: "카테고리", match: ["/category/"] },
  { href: "/tags", label: "태그" },
];

/** 성인 탭. 사이트가 성인 콘텐츠를 노출할 때만 기본 탭 뒤에 붙는다(관리자 설정 adultContentVisible) */
const ADULT_TAB: DiscoverTab = { href: "/adult", label: "짜릿한", adult: true };

/** 사이트 설정 pinnedTag 값 → 고정 태그 이름. 비어 있으면 고정 탭이 없다 */
export function pinnedTagOf(value: string | null | undefined) {
  return value?.trim() || null;
}

/**
 * 탐색 탭 줄. 성인 탭(adult)과 고정 태그는 기본 탭 뒤에 붙인다 (설정을 읽기 전 화면과 다른 탭 위치가 같도록).
 * 설정을 읽기 전에는 성인 탭을 그리지 않는다: 성인 콘텐츠를 숨기는 중에 첫 화면(HTML)에도 성인 탭이 나오지 않게 한다.
 */
export function discoverTabs(pinnedTag: string | null, opts: { adult?: boolean } = {}): DiscoverTab[] {
  const tabs = opts.adult ? [...BASE_TABS, ADULT_TAB] : BASE_TABS;
  if (!pinnedTag) return tabs;
  return [...tabs, { href: `/tags/${encodeURIComponent(pinnedTag)}`, label: pinnedTag, event: true }];
}

function decodePath(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function tabMatches(tab: DiscoverTab, path: string) {
  const href = decodePath(tab.href);
  if (href === "/") return path === "/";
  if (path === href || path.startsWith(`${href}/`)) return true;
  return tab.match?.some((m) => path.startsWith(m)) ?? false;
}

/** 작품이 min편보다 적은 탭은 감춘다. 지금 보는 탭(active)은 남기고, 수를 읽지 못했으면(null) 모두 보인다 */
export function stockedTabs(tabs: DiscoverTab[], counts: TabCounts | null, min: number, active: string | null) {
  return counts ? tabs.filter(tab => tab.href === active || (counts[tab.href] ?? min) >= min) : tabs;
}

/** 지금 경로에서 활성으로 표시할 탭. 고정 태그 탭이 '태그' 탭보다 앞선다 */
export function activeTabHref(tabs: DiscoverTab[], pathname: string): string | null {
  const path = decodePath(pathname);
  const tab = tabs.find((t) => t.event && tabMatches(t, path)) ?? tabs.find((t) => !t.event && tabMatches(t, path));
  return tab?.href ?? null;
}

// ── 태그 여러 개 고르기 (/tags) ─────────────────────────────────────────

/** 대소문자만 다른 태그는 같은 태그다. 저장된 이름은 그대로 두고 화면과 조회에서만 이 값으로 견준다 */
export function tagKey(name: string) {
  return name.toLowerCase();
}

/** 많이 쓴 순서의 태그 목록에서 대소문자만 다른 것을 하나로 합친다. 가장 많이 쓴 이름이 남고 수는 더한다 */
export function mergeTags(rows: readonly { name: string; count: number }[]) {
  const merged = new Map<string, { name: string; count: number }>();
  for (const { name, count } of rows) {
    const same = merged.get(tagKey(name));
    if (same) same.count += count;
    else merged.set(tagKey(name), { name, count });
  }
  // 같은 수는 받은 순서를 지킨다
  return [...merged.values()].sort((a, b) => b.count - a.count);
}

/** 한 번에 고를 수 있는 태그 수 */
export const MAX_SELECTED_TAGS = 5;

/** ?selected=a,b 값 → 고른 태그 목록 (빈 값·30자 넘는 값·중복 제외, 최대 MAX_SELECTED_TAGS개) */
export function parseSelectedTags(raw: unknown) {
  const value = typeof raw === "string" ? raw : "";
  const list = value
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 30);
  return list.filter((t, i) => list.findIndex((other) => tagKey(other) === tagKey(t)) === i).slice(0, MAX_SELECTED_TAGS);
}

/**
 * 태그 조합 주소. 칩마다 다른 조합으로 이어져 주소가 사실상 끝없이 늘어나므로
 * robots.txt(app/robots.ts)가 `/tags?`를 막고, 조합 링크에는 rel="nofollow"를 단다.
 */
export function tagsHref(selected: string[], sort?: string) {
  const qs = new URLSearchParams();
  if (selected.length) qs.set("selected", selected.join(","));
  if (sort && sort !== "popular" && selected.length) qs.set("sort", sort);
  const s = qs.toString();
  return s ? `/tags?${s}` : "/tags";
}

export function pickParams(sp: Record<string, string | string[] | undefined>, keys: string[]) {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = sp[k];
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

/** 같은 목록에서 표시 중인 조건(아직 조회 중인 선택 포함)에 한 조건만 바꾼다. */
export function filterHref(basePath: string, params: Record<string, string>, name: string, value: string | null) {
  const next = new URLSearchParams(params);
  if (value === null) next.delete(name);
  else next.set(name, value);
  // 이 두 목록은 관계 장르마다 소재 후보가 다르다.
  if (name === "pairing" && (basePath === "/romance" || basePath === "/drip-only")) next.delete("tag");
  return next.size ? `${basePath}?${next}` : basePath;
}

export function toggleTagHref(selected: string[], name: string, sort?: string) {
  const others = selected.filter(t => tagKey(t) !== tagKey(name));
  const next = others.length < selected.length ? others : [...selected, name].slice(-MAX_SELECTED_TAGS);
  return tagsHref(next, sort);
}
