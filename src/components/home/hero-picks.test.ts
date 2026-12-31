import assert from "node:assert/strict";
import { test } from "node:test";
import type { CharacterCardData } from "@/lib/queries/characters";
import { pairingChips, pickHeroes } from "./hero-picks";

const work = (id: string, creatorId: string, rest: Partial<CharacterCardData> = {}): CharacterCardData => ({
  id, creatorId, name: id, description: "'오늘은 같이 가요.' 비가 온다", tagline: "", imageUrl: "/a.webp", chatCount: 0, likeCount: 0,
  isAdult: false, isOfficial: false, isExclusive: false, pairing: "bl", publishedAt: null, creatorName: creatorId, tags: [], ...rest,
});
const scenes = (...ids: string[]) => new Map(ids.map(id => [id, "scene-" + id]));
const ids = (list: { id: string }[]) => list.map(c => c.id);

test("대표는 편성 순서대로 서로 다른 제작자에서 고르고 모자라면 같은 제작자로 채운다", () => {
  const works = [work("a", "1"), work("b", "1"), work("c", "2"), work("a", "1")];
  assert.deepEqual(ids(pickHeroes(works, scenes("a", "b", "c"), "all")), ["a", "c", "b"]);
  assert.deepEqual(ids(pickHeroes([...works, work("d", "3"), work("e", "4")], scenes("a", "b", "c", "d", "e"), "all")), ["a", "c", "d"]);
});

test("체험할 장면이나 표지가 없는 작품과 성인 작품은 대표가 되지 않는다", () => {
  const works = [work("장면 없음", "1"), work("표지 없음", "2", { imageUrl: null }), work("성인", "3", { isAdult: true }), work("a", "4")];
  assert.deepEqual(ids(pickHeroes(works, scenes("표지 없음", "성인", "a"), "all")), ["a"]);
  assert.deepEqual(pickHeroes([], scenes(), "bl"), []);
});

test("고른 관계의 작품이 먼저 대표가 된다", () => {
  const works = [work("미지정", "1", { pairing: "none" }), work("비엘", "2"), work("둘 다", "3", { pairing: "both" })];
  assert.deepEqual(ids(pickHeroes(works, scenes("미지정", "비엘", "둘 다"), "hl")), ["둘 다", "미지정", "비엘"]);
});

test("윗줄에는 관계와 소재만 두고 응모 태그와 겹치는 관계 태그는 뺀다", () => {
  const [hero] = pickHeroes([work("a", "1", { tags: ["공모", "BL", "재회", "순애", "일상"] })], scenes("a"), "all", new Set(["공모"]));
  assert.deepEqual(hero, { id: "a", name: "a", imageUrl: "/a.webp", line: "“오늘은 같이 가요.”", kicker: "BL · 재회 · 순애", sceneId: "scene-a" });
});

test("공개작이 네 편보다 적은 관계 칩은 숨기고 이미 고른 값은 남긴다", () => {
  const counts = { bl: 3, hl: 2, both: 1, gl: 3, none: 9 };
  assert.deepEqual(pairingChips(counts, "all").map(o => o.value), ["all", "bl"]);
  assert.deepEqual(pairingChips(counts, "gl").map(o => o.value), ["all", "bl", "gl"]);
  assert.deepEqual(pairingChips({}, "all").map(o => o.value), ["all"]);
});
