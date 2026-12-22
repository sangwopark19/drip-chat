import assert from "node:assert/strict";
import { test } from "node:test";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { HomeSection } from "@/lib/queries/home";
import { homeFeed } from "./first-shelves";

function work(id: string, creatorId: string, date = 1): CharacterCardData {
  return {
    id, creatorId, publishedAt: new Date(date), imageUrl: null, name: id, description: "작품 소개",
    tagline: "{{char}}의 이야기", creatorName: creatorId, chatCount: 20, likeCount: 3,
    isAdult: false, isExclusive: false, isOfficial: false, pairing: "none", tags: ["겨울"],
  };
}
function shelf(kind: string, ...items: CharacterCardData[]): HomeSection {
  return { id: kind, title: kind, kind, items };
}

test("기획전과 부스트가 겹쳐도 제작자별 최신작부터 보여주고 각 목록 순서는 그대로 둔다", () => {
  const [a, b, c, d, e] = [work("a", "1"), work("b", "2", 2), work("c", "2"), work("d", "3"), work("e", "4")];
  const sections = [shelf("contest", a, c, b, d), shelf("boost", b, c, d, a), shelf("popular", e, b, a)];
  const { ids, firstCount, filters, works } = homeFeed(sections);
  assert.deepEqual(ids.slice(0, firstCount), ["a", "b", "d", "e"]);
  assert.deepEqual(ids.slice(firstCount), ["c"]);
  assert.deepEqual(filters.map(s => s.ids), [["a", "c", "b", "d"], ["b", "c", "d", "a"], ["e", "b", "a"]]);
  assert.deepEqual(filters[0].grouped?.ids, ["a", "b", "d"]);
  assert.deepEqual(filters[1].grouped?.ids, ["b", "d", "a"]);
  assert.deepEqual(filters[1].grouped?.related.get("b"), ["c"]);
  assert.equal(filters[2].grouped, undefined);
  assert.equal(works.size, 5);
  assert.equal(works.get("a")?.blurb, "a의 이야기");
  assert.equal(works.get("a")?.count, null);
  assert.equal(sections[0].items[1], c);
});

test("같은 제작자의 작품만 있어도 더보기와 순위 필터에서 빠지지 않는다", () => {
  const a = work("one", "maker"), b = work("two", "maker");
  const feed = homeFeed([{ ...shelf("male_today", a, b), ranked: true }, shelf("new", b)]);
  assert.deepEqual(feed.ids, ["one", "two"]);
  assert.equal(feed.firstCount, 1);
  assert.equal(feed.filters[0].ranked, true);
  assert.equal(homeFeed([shelf("boost", a)]).firstCount, 1);
  assert.deepEqual(homeFeed([]).ids, []);
});

test("관심·팔로잉 전용 작품이 일반 피드에 섞이지 않고 추천의 우선순위는 유지된다", () => {
  const a = work("a", "1"), b = work("b", "1", 3);
  const feed = homeFeed([
    shelf("recommend", a), shelf("contest", b),
    { ...shelf("liked", work("link", "2"), a), liked: true }, shelf("following", work("other", "3")),
  ]);
  assert.deepEqual(feed.ids, ["a", "b"]);
  assert.equal(feed.source.get("a"), "recommend");
  assert.deepEqual(feed.filters.at(-2)?.ids, ["link", "a"]);
});

test("고정 분류는 직접 열 수 있고 운영 목록에 없는 작품을 전체에 끼우지 않는다", () => {
  const feed = homeFeed([
    shelf("popular", work("public", "maker")),
    { ...shelf("official", work("official", "system")), filterOnly: true },
  ]);
  assert.deepEqual(feed.ids, ["public"]);
  assert.deepEqual(feed.filters[0].ids, ["official"]);
});

test("응모 태그가 모든 카드의 첫 소재로 반복되지 않으며 다른 태그가 없으면 유지한다", () => {
  const a = { ...work("a", "one"), tags: ["공모", "계약연애", "로맨스"] };
  const b = { ...work("b", "two"), tags: ["공모"] };
  const { works } = homeFeed([{ ...shelf("contest", a, b), contestTag: "공모" }]);
  assert.deepEqual(works.get("a")?.tags, ["계약연애", "로맨스"]);
  assert.deepEqual(works.get("b")?.tags, ["공모"]);
});
