import { cardLine } from "@/lib/character-intro";
import { pairingBadges, pairingPreferenceOf, PAIRING_FILTER_OPTIONS, pairingsFor, type PairingFilter } from "@/lib/pairing";
import type { CharacterCardData } from "@/lib/queries/characters";

/** 홈 대표 자리 수 */
export const HERO_SIZE = 3;
/** 공개작이 이보다 적은 관계는 홈 칩에 두지 않는다. 고르자마자 화면이 비지 않게 한다 */
export const PAIRING_CHIP_MIN = 4;

export type HeroWork = { id: string; name: string; imageUrl: string; line: string; kicker: string; sceneId: string };

/**
 * 편성 순서를 지키며 대표 작품을 고른다. 고른 관계의 작품이 먼저고, 자리가 남으면 관계를 정하지 않은 작품을 쓴다.
 * 제작자가 겹치지 않게 고른 뒤 모자란 자리만 같은 제작자의 작품으로 채운다.
 * scenes에는 가입 없이 바로 열 수 있는 작품의 첫 시작 설정 ID만 들어 있다(lib/queries/home-hero.ts).
 */
export function pickHeroes(works: CharacterCardData[], scenes: ReadonlyMap<string, string>, pairing: string, contestTags: ReadonlySet<string> = new Set()): HeroWork[] {
  const preferred = pairingPreferenceOf(pairing)?.preferred;
  const suits = (c: CharacterCardData) => !preferred || preferred.some(value => value === c.pairing);
  const open = [...new Map(works.map(c => [c.id, c])).values()].filter(c => c.imageUrl && !c.isAdult && scenes.has(c.id));
  const ordered = [...open.filter(suits), ...open.filter(c => !suits(c))];
  const creators = new Set<string>();
  const distinct = ordered.filter(c => !creators.has(c.creatorId) && creators.add(c.creatorId));
  return [...new Set([...distinct, ...ordered])].slice(0, HERO_SIZE).map(c => ({
    id: c.id, name: c.name, imageUrl: c.imageUrl!, line: cardLine(c), sceneId: scenes.get(c.id)!,
    kicker: [pairingBadges(c.pairing).join("·"), ...c.tags.filter(tag => !contestTags.has(tag) && !/^(?:bl|hl|gl)$/i.test(tag)).slice(0, 2)]
      .filter(Boolean).join(" · "),
  }));
}

const CHIP_ORDER: PairingFilter[] = ["all", "bl", "gl", "hl"];

/** 홈 관계 칩. 작품이 적은 관계는 숨기되 이미 고른 값은 되돌릴 수 있게 남긴다. counts는 관계 값별 볼 수 있는 공개작 수다 */
export function pairingChips(counts: Readonly<Record<string, number>>, selected: PairingFilter) {
  return PAIRING_FILTER_OPTIONS.filter(({ value }) => value === "all" || value === selected ||
    (pairingsFor(value) ?? []).reduce((sum, key) => sum + (counts[key] ?? 0), 0) >= PAIRING_CHIP_MIN)
    .map(({ value, label }) => ({ value, label }))
    .sort((a, b) => CHIP_ORDER.indexOf(a.value) - CHIP_ORDER.indexOf(b.value));
}
