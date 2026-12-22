import { cardBlurb } from "@/lib/character-intro";
import { SHOW_PUBLIC_POPULARITY } from "@/lib/public-stats";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { HomeSection } from "@/lib/queries/home";
import type { HomeLineup, HomeLineups } from "@/lib/queries/home-lineup";
import { HOME_PAGE_SIZE } from "@/lib/discover";

// 같은 작품의 소개와 표지 주소를 섹션 수만큼 반복해 전송하지 않는다.
function poster(c: CharacterCardData, contestTags: Set<string>) {
  const topics = c.tags.filter(tag => !contestTags.has(tag));
  return {
    id: c.id, name: c.name, imageUrl: c.imageUrl, creatorName: c.creatorName,
    isAdult: c.isAdult, tags: (topics.length ? topics : c.tags).slice(0, 4),
    blurb: cardBlurb(c).replace(/!\[[^\]]*\]\([^)]*\)|https?:\/\/\S+|<[^>]*>/gi, "").replace(/\s+/g, " ").trim().slice(0, 120),
    count: SHOW_PUBLIC_POPULARITY ? c.chatCount : null,
  };
}

export type HomePoster = ReturnType<typeof poster>;

/** 공모전·부스트의 같은 제작자 작품은 최신 공개작이 대표다. 동률이면 원래 순서를 지킨다. */
export function leadWorks<T extends Pick<CharacterCardData, "id" | "creatorId" | "publishedAt">>(items: T[]) {
  const latest = new Map<string, T>();
  for (const item of items) {
    const prev = latest.get(item.creatorId);
    if (!prev || (item.publishedAt?.getTime() ?? 0) > (prev.publishedAt?.getTime() ?? 0)) {
      latest.set(item.creatorId, item);
    }
  }
  if (latest.size === items.length) return;
  const related = new Map<string, string[]>();
  for (const item of items) {
    const lead = latest.get(item.creatorId)!;
    if (lead === item) continue;
    const siblings = related.get(lead.id);
    if (siblings) siblings.push(item.id);
    else related.set(lead.id, [item.id]);
  }
  return { leads: items.filter(item => latest.get(item.creatorId) === item), related };
}

/** 실제 노출 대상과 교집합만 쓴다. 새 응모작은 지정한 더보기 순서 다음에 이어진다. */
export function promotionOrder(config: Pick<HomeLineup, "opening" | "later">, candidates: string[]) {
  const rest = new Set(candidates);
  const opening = config.opening.filter(id => rest.delete(id));
  const later = config.later.filter(id => rest.delete(id));
  if (!opening.length && !later.length) return;
  return { opening, later: [...later, ...rest] };
}

/** 짧은 목록은 첫 화면을 줄이고 긴 목록은 첫 더보기의 중간에서 이어 붙인다. */
function pages(ids: string[], later: string[], initialCount = ids.length) {
  const firstCount = Math.min(HOME_PAGE_SIZE, initialCount);
  const at = Math.min(ids.length, firstCount + Math.floor(HOME_PAGE_SIZE / 2));
  return { ids: [...ids.slice(0, at), ...later, ...ids.slice(at)], firstCount };
}

/** 첫 편성은 제작자 중복과 무관하다. 나머지 칸은 기존 추천 순서로 서로 다른 제작자를 소개한다. */
export function homeFeed(
  sections: HomeSection[],
  lineup: CharacterCardData[] = [],
  secondPage: ReadonlySet<string> = new Set(),
  promotions?: Pick<HomeLineups, "christmas" | "boost">,
) {
  const contestTags = new Set(sections.flatMap(section => section.contestTag ? [section.contestTag] : []));
  const works = new Map<string, HomePoster>();
  const source = new Map<string, string>();
  const creators = new Set<string>();
  const first: string[] = [];
  for (const item of lineup) {
    if (works.has(item.id)) continue;
    works.set(item.id, poster(item, contestTags));
    source.set(item.id, "아른 추천");
    if (secondPage.has(item.id)) continue;
    first.push(item.id);
    creators.add(item.creatorId);
  }

  const filters = sections.filter(s => s.items.length).map(row => {
    const { items, ...section } = row;
    for (const item of items) {
      if (!works.has(item.id)) works.set(item.id, poster(item, contestTags));
    }
    // 순위 숫자가 있는 목록은 순번을 보존한다. 그 외에는 제작자별 대표·관련 링크를 계산하기 전에 분리한다.
    const initial = section.ranked ? items : items.filter(item => !secondPage.has(item.id));
    const deferred = new Set(items.filter(item => secondPage.has(item.id)).map(item => item.id));
    const later = section.ranked ? [] : [...secondPage].filter(id => deferred.has(id));
    const group = !section.ranked && (section.kind === "contest" || section.kind === "boost")
      ? leadWorks(initial) : undefined;
    const leads = group?.leads ?? initial;
    // 찜은 링크 공개작도 포함한다. 팔로잉은 홈 장르 선호와 별개다.
    if (!section.filterOnly && !section.liked && section.kind !== "following") {
      for (const item of items) {
        if (!source.has(item.id)) source.set(item.id, section.title);
      }
      for (const item of leads) {
        if (creators.has(item.creatorId) || secondPage.has(item.id)) continue;
        first.push(item.id);
        creators.add(item.creatorId);
      }
    }
    // 전체 후보와 출처를 정한 뒤 해당 필터의 표지 순서만 바꾼다. 같은 제작자의 지정작도 각각 보여 준다.
    const config = section.kind === "boost" ? promotions?.boost
      : section.kind === "contest" && section.contestSlug === "christmas" ? promotions?.christmas : undefined;
    const custom = !section.ranked && config && promotionOrder(config, items.map(item => item.id));
    if (custom) {
      return {
        ...section, ids: [...custom.opening, ...custom.later], firstCount: custom.opening.length, grouped: undefined,
      };
    }
    return {
      ...section, ...pages(initial.map(item => item.id), later),
      grouped: group && { ...pages(leads.map(item => item.id), later), related: group.related },
    };
  });
  // 필터에서 고정 분류만 왼쪽에 두고 전체의 작품 순서는 바꾸지 않는다.
  const priority = (kind: string) => kind === "exclusive" ? 0 : kind === "official" ? 1 : 2;
  filters.sort((a, b) => priority(a.kind) - priority(b.kind));
  const picked = new Set(first);
  const ids = first.concat([...source.keys()].filter(id => !picked.has(id) && !secondPage.has(id)));
  const later = [...secondPage].filter(id => source.has(id));
  return { works, source, filters, ...pages(ids, later, first.length) };
}

export type HomeFeed = ReturnType<typeof homeFeed>;
