import type { CardWork } from "@/components/character/character-card";
import { cardLine } from "@/lib/character-intro";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { HomeSection } from "@/lib/queries/home";
import type { HomeLineup, HomeLineups } from "@/lib/queries/home-lineup";
import type { HomePicks } from "@/lib/queries/home-picks";
import { HOME_PAGE_SIZE } from "@/lib/discover";

/** 카드에 보이는 값만 남긴다. 소개 원문은 브라우저로 보내지 않는다. */
export function cardWork(c: CharacterCardData): CardWork {
  return { id: c.id, name: c.name, imageUrl: c.imageUrl, isAdult: c.isAdult, pairing: c.pairing, tagline: cardLine(c) };
}

/** 공모전·부스트의 같은 제작자 작품은 최신 공개작이 대표다. 동률이면 원래 순서를 지킨다. */
export function leadWorks<T extends Pick<CharacterCardData, "id" | "creatorId" | "publishedAt">>(items: T[]) {
  const latest = new Map<string, T>();
  for (const item of items) {
    const prev = latest.get(item.creatorId);
    if (!prev || (item.publishedAt?.getTime() ?? 0) > (prev.publishedAt?.getTime() ?? 0)) {
      latest.set(item.creatorId, item);
    }
  }
  return items.filter(item => latest.get(item.creatorId) === item);
}

/** 실제 노출 대상과 교집합만 쓴다. 새 응모작은 지정한 더보기 순서 다음에 이어진다. */
export function promotionOrder(config: Pick<HomeLineup, "opening" | "later">, candidates: string[]) {
  const rest = new Set(candidates);
  const opening = config.opening.filter(id => rest.delete(id));
  const later = config.later.filter(id => rest.delete(id));
  if (!opening.length && !later.length) return;
  return { opening, later: [...later, ...rest] };
}

/** 넓은 화면에서 넘기지 않고 보이는 표지 수 */
const ROW_HEAD = 6;

/**
 * 홈 가로 줄을 위에서부터 놓으며 같은 표지로 시작하는 줄이 이어지지 않게 한다.
 * keep은 순위·행사 편성·관계별 인기처럼 순서가 뜻인 줄, spread는 위에서 덜 보인 작품을 앞에 세우는 줄이다. 빼는 작품은 없다.
 */
export function rowSpread() {
  const seen = new Map<string, number>();
  const count = (id: string) => seen.get(id) ?? 0;
  const keep = (ids: string[]) => {
    for (const id of ids.slice(0, ROW_HEAD)) seen.set(id, count(id) + 1);
    return ids;
  };
  return { keep, spread: (ids: string[]) => keep([...ids].sort((a, b) => count(a) - count(b))) };
}

/** 뒤로 미룬 작품은 첫 묶음에 넣지 않고 첫 더보기의 중간에서 이어 붙인다. */
function pages(ids: string[], later: string[]) {
  const firstCount = Math.min(HOME_PAGE_SIZE, ids.length);
  const at = Math.min(ids.length, firstCount + Math.floor(HOME_PAGE_SIZE / 2));
  return { ids: [...ids.slice(0, at), ...later, ...ids.slice(at)], firstCount };
}

/**
 * 첫 화면의 빈자리를 자동 추천으로 채운다. 편성 순서는 그대로 두고 넷째·여덟째·열두째 칸에 하나씩 끼워
 * 신작이 맨 아래에만 몰리지 않게 한다. 빈자리가 한두 칸이면 뒤쪽 줄부터 쓴다.
 */
function fillFirstPage(pins: string[], auto: string[]) {
  const free = HOME_PAGE_SIZE - pins.length;
  const [pinned, next] = [[...pins], [...auto]];
  const page: string[] = [];
  for (let at = 1; at <= HOME_PAGE_SIZE; at++) {
    const open = at % 4 === 0 && (HOME_PAGE_SIZE - at) / 4 < free;
    const id = (open && next.length) || !pinned.length ? next.shift() : pinned.shift();
    if (id) page.push(id);
  }
  return page;
}

/**
 * 홈의 '모든 작품' 순서(ids)와 편성한 가로 줄(shelves).
 * 첫 편성은 제작자 중복과 무관하다. 남는 칸은 신작, 개인 추천, 완성도 순으로 서로 다른 제작자를 소개하고
 * 그다음은 제작자와 관계없이 완성도순으로 잇는다.
 */
export function homeFeed(
  sections: HomeSection[],
  lineup: CharacterCardData[] = [],
  secondPage: ReadonlySet<string> = new Set(),
  promotions?: Pick<HomeLineups, "christmas" | "boost">,
  picks: HomePicks = { works: [], fresh: [] },
) {
  const works = new Map<string, CardWork>();
  const listed = new Set<string>();
  const creators = new Set<string>();
  const pins: string[] = [];
  const auto: string[] = [];
  for (const item of lineup) {
    if (works.has(item.id)) continue;
    works.set(item.id, cardWork(item));
    listed.add(item.id);
    if (secondPage.has(item.id)) continue;
    pins.push(item.id);
    creators.add(item.creatorId);
  }
  // 첫 편성에 다른 작품이 있는 제작자의 신작도 한 편은 소개한다.
  const fresh = picks.fresh.filter(item => !works.has(item.id) && !secondPage.has(item.id));
  for (const item of leadWorks(fresh)) {
    auto.push(item.id);
    creators.add(item.creatorId);
  }
  for (const item of fresh) {
    works.set(item.id, cardWork(item));
    listed.add(item.id);
  }

  const personal = new Set<string>();
  const candidates: CharacterCardData[] = [];
  const shelves = sections.filter(section => section.items.length).map(({ items, ...section }) => {
    for (const item of items) {
      if (!works.has(item.id)) works.set(item.id, cardWork(item));
    }
    // 순위 숫자가 있는 줄은 순번을 보존한다. 그 외에는 뒤로 미룬 작품을 줄 끝에 둔다.
    const initial = section.ranked ? items : items.filter(item => !secondPage.has(item.id));
    const deferred = new Set(items.filter(item => secondPage.has(item.id)).map(item => item.id));
    const later = section.ranked ? [] : [...secondPage].filter(id => deferred.has(id));
    const promotion = section.kind === "contest" || section.kind === "boost";
    const leads = promotion && !section.ranked ? leadWorks(initial) : initial;
    // 팔로잉은 홈 장르 선호와 별개라 모든 작품에 섞지 않는다.
    if (!section.rowOnly) {
      for (const item of items) listed.add(item.id);
      if (section.kind === "recommend") items.forEach(item => personal.add(item.id));
      candidates.push(...leads);
    }
    // 전체 후보를 정한 뒤 해당 줄의 표지 순서만 바꾼다. 같은 제작자의 지정작도 각각 보여 준다.
    const config = section.kind === "boost" ? promotions?.boost
      : section.kind === "contest" && section.contestSlug === "christmas" ? promotions?.christmas : undefined;
    const custom = !section.ranked && config && promotionOrder(config, items.map(item => item.id));
    return {
      ...section,
      ids: custom ? [...custom.opening, ...custom.later]
        : [...new Set([...leads, ...initial].map(item => item.id)), ...later],
    };
  });

  // 줄은 15편까지만 읽는다. 어느 줄에도 들지 못한 공개작도 모든 작품에서는 끝까지 볼 수 있다.
  for (const item of picks.works) {
    if (!works.has(item.id)) works.set(item.id, cardWork(item));
    listed.add(item.id);
    candidates.push(item);
  }
  const order = new Map(picks.works.map((item, i) => [item.id, i]));
  const rank = (id: string) => personal.has(id) ? -1 : order.get(id) ?? picks.works.length;
  for (const item of candidates.sort((a, b) => rank(a.id) - rank(b.id))) {
    if (creators.has(item.creatorId) || secondPage.has(item.id)) continue;
    auto.push(item.id);
    creators.add(item.creatorId);
  }
  const first = fillFirstPage(pins, auto);
  const rest = new Set([...pins, ...auto, ...listed].filter(id => !first.includes(id) && !secondPage.has(id)));
  const later = [...secondPage].filter(id => listed.has(id));
  return { works, shelves, ...pages([...first, ...[...rest].sort((a, b) => rank(a) - rank(b))], later) };
}
