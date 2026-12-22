import { cardBlurb } from "@/lib/character-intro";
import { SHOW_PUBLIC_POPULARITY } from "@/lib/public-stats";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { HomeSection } from "@/lib/queries/home";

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
function leadWorks(section: HomeSection) {
  if (section.ranked || (section.kind !== "contest" && section.kind !== "boost")) return;
  const latest = new Map<string, CharacterCardData>();
  for (const item of section.items) {
    const prev = latest.get(item.creatorId);
    if (!prev || (item.publishedAt?.getTime() ?? 0) > (prev.publishedAt?.getTime() ?? 0)) {
      latest.set(item.creatorId, item);
    }
  }
  if (latest.size === section.items.length) return;
  const related = new Map<string, string[]>();
  for (const item of section.items) {
    const lead = latest.get(item.creatorId)!;
    if (lead === item) continue;
    const siblings = related.get(lead.id);
    if (siblings) siblings.push(item.id);
    else related.set(lead.id, [item.id]);
  }
  return { leads: section.items.filter(item => latest.get(item.creatorId) === item), related };
}

/**
 * 전체는 여러 제작자를 먼저 소개한다. 각 필터는 서버의 원본 순서·순위·참여작을 유지한다.
 * 찜은 링크 공개작도 담을 수 있으므로 전체에 합치지 않는다. 팔로잉도 장르 선호와 독립적이다.
 */
export function homeFeed(sections: HomeSection[]) {
  const contestTags = new Set(sections.flatMap(section => section.contestTag ? [section.contestTag] : []));
  const works = new Map<string, HomePoster>();
  const source = new Map<string, string>();
  const creators = new Set<string>();
  const first: string[] = [];
  const filters = sections.filter(s => s.items.length).map(row => {
    const { items, ...section } = row;
    const group = leadWorks(row);
    for (const item of items) {
      if (!works.has(item.id)) works.set(item.id, poster(item, contestTags));
    }
    const leads = group?.leads ?? items;
    if (!section.filterOnly && !section.liked && section.kind !== "following") {
      for (const item of items) {
        if (!source.has(item.id)) source.set(item.id, section.title);
      }
      for (const item of leads) {
        if (creators.has(item.creatorId)) continue;
        first.push(item.id);
        creators.add(item.creatorId);
      }
    }
    return {
      ...section, ids: items.map(item => item.id),
      grouped: group && { ids: leads.map(item => item.id), related: group.related },
    };
  });
  // 필터에서 고정 분류만 왼쪽에 두고 전체의 작품 순서는 바꾸지 않는다.
  const priority = (kind: string) => kind === "exclusive" ? 0 : kind === "official" ? 1 : 2;
  filters.sort((a, b) => priority(a.kind) - priority(b.kind));
  const picked = new Set(first);
  const ids = first.concat([...source.keys()].filter(id => !picked.has(id)));
  return { works, source, filters, ids, firstCount: first.length };
}

export type HomeFeed = ReturnType<typeof homeFeed>;
