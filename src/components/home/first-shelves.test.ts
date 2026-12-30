import assert from "node:assert/strict";
import { test } from "node:test";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { HomeSection } from "@/lib/queries/home";
import { homeFeed, rowSpread } from "./first-shelves";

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

test("기획전과 부스트가 겹쳐도 제작자별 최신작부터 보여주고 순위·인기 줄의 순서는 그대로 둔다", () => {
  const [a, b, c, d, e] = [work("a", "1"), work("b", "2", 2), work("c", "2"), work("d", "3"), work("e", "4")];
  const sections = [shelf("contest", a, c, b, d), shelf("boost", b, c, d, a), shelf("popular", e, b, a)];
  const { ids, firstCount, shelves, works } = homeFeed(sections);
  // 제작자별 대표작이 먼저고, 남는 칸은 같은 제작자의 다른 작품으로 채운다.
  assert.deepEqual(ids, ["a", "b", "d", "e", "c"]);
  assert.equal(firstCount, 5);
  assert.deepEqual(shelves.map(s => s.ids), [["a", "b", "d", "c"], ["b", "d", "a", "c"], ["e", "b", "a"]]);
  assert.equal(works.size, 5);
  // 카드에 쓰는 값만 남고 소개 원문·제작자·대화 수는 브라우저로 보내지 않는다.
  assert.deepEqual(works.get("a"), { id: "a", name: "a", imageUrl: null, isAdult: false, pairing: "none", tagline: "a의 이야기" });
  assert.equal(sections[0].items[1], c);
});

test("같은 제작자의 작품만 있어도 더보기와 순위 줄에서 빠지지 않는다", () => {
  const a = work("one", "maker"), b = work("two", "maker");
  const feed = homeFeed([{ ...shelf("male_today", a, b), ranked: true }, shelf("new", b)]);
  assert.deepEqual(feed.ids, ["one", "two"]);
  assert.equal(feed.firstCount, 2);
  assert.equal(feed.shelves[0].ranked, true);
  assert.equal(homeFeed([shelf("boost", a)]).firstCount, 1);
  assert.deepEqual(homeFeed([]).ids, []);
});

test("팔로잉처럼 줄에만 쓰는 목록은 모든 작품에 섞이지 않고 추천의 우선순위는 유지된다", () => {
  const a = work("a", "1"), b = work("b", "1", 3);
  const feed = homeFeed([
    shelf("recommend", a), shelf("contest", b),
    { ...shelf("following", work("other", "3"), a), rowOnly: true },
    { ...shelf("exclusive", work("only", "system")), rowOnly: true },
  ]);
  assert.deepEqual(feed.ids, ["a", "b"]);
  assert.deepEqual(feed.shelves.map(s => s.ids), [["a"], ["b"], ["other", "a"], ["only"]]);
});

test("같은 제작자의 여러 편도 편성 순서를 지키고 개인 추천 첫 작품은 첫 더보기로 넘긴다", () => {
  const opening = Array.from({ length: 11 }, (_, i) => work("p" + i, "same"));
  const later = work("later", "B");
  const rest = Array.from({ length: 50 }, (_, i) => work("x" + i, String(i)));
  const feed = homeFeed([
    shelf("recommend", later, opening[1], ...rest), shelf("popular", ...opening, later),
  ], [...opening, later], new Set(["later"]));
  assert.deepEqual(feed.ids.slice(0, 11), opening.map(c => c.id));
  assert.equal(feed.ids[11], "x0");
  assert.equal(feed.firstCount, 12);
  assert(feed.ids.slice(feed.firstCount, feed.firstCount + 12).includes("later"));
  for (const { ids } of feed.shelves) assert.equal(ids.at(-1), "later");
  for (const { ids } of [feed, ...feed.shelves]) assert.equal(ids.length, new Set(ids).size);
});

test("작품 수가 적은 기획전·부스트·팔로잉에도 뒤로 미룬 작품은 줄 끝에 둔다", () => {
  const a = work("a", "maker", 1), later = work("later", "maker", 3), b = work("b", "other");
  const feed = homeFeed([
    shelf("contest", later, a, b), shelf("boost", later, a, b, work("c", "maker", 2)),
    { ...shelf("following", later, b), rowOnly: true },
  ], [], new Set(["later"]));
  assert.deepEqual(feed.shelves.map(s => s.ids), [["a", "b", "later"], ["b", "c", "a", "later"], ["b", "later"]]);
  assert.deepEqual(feed.ids.slice(feed.firstCount), ["later"]);
});

test("뒤로 미룬 순서는 해당 줄의 대상에만 적용하고 실제 순위는 유지한다", () => {
  const a = work("a", "one"), b = work("b", "two"), c = work("c", "three"), d = work("d", "four");
  const feed = homeFeed([
    shelf("contest", a, b, c), { ...shelf("male_today", a, b, c), ranked: true },
  ], [d, c, a], new Set(["d", "c", "a"]));
  assert.deepEqual(feed.ids, ["b", "d", "c", "a"]);
  assert.deepEqual(feed.shelves[0].ids, ["b", "c", "a"]);
  assert.deepEqual(feed.shelves[1].ids, ["a", "b", "c"]);
});

test("편성 단독 후보도 합치고 차단 등으로 조회되지 않은 작품은 만들지 않는다", () => {
  const a = work("a", "one");
  assert.deepEqual(homeFeed([], [a], new Set(["absent"])).ids, ["a"]);
  const ranked = { ...shelf("male_today", work("later", "two"), a), ranked: true };
  const feed = homeFeed([ranked], [], new Set(["later"]));
  assert.deepEqual(feed.shelves[0].ids, ["later", "a"]);
  assert.deepEqual(feed.ids, ["a", "later"]);
  assert.equal(feed.firstCount, 1);
});

test("크리스마스와 부스트는 서로 다른 첫 화면·더보기 순서를 쓰고 홈 전체와 다른 행사에 영향을 주지 않는다", () => {
  const a = work("a", "same"), b = work("b", "same", 3), c = work("c", "other"), d = work("d", "new");
  const sections = [
    { ...shelf("contest", a, b, c, d), contestSlug: "christmas" },
    shelf("boost", c, b, a, d),
    { ...shelf("contest", a, b, c, d), contestSlug: "other" },
  ];
  const globalLater = new Set(["c"]);
  const auto = homeFeed(sections, [a, c], globalLater);
  const editor = {
    christmas: { opening: ["c", "a", "b"], later: [], revision: null },
    boost: { opening: ["b"], later: ["a", "c"], revision: null },
  };
  const actual = homeFeed(sections, [a, c], globalLater, editor);
  assert.deepEqual(actual.ids, auto.ids);
  assert.equal(actual.firstCount, auto.firstCount);
  assert.deepEqual(actual.shelves[2], auto.shelves[2]);
  assert.deepEqual(actual.shelves[0].ids, ["c", "a", "b", "d"]);
  assert.deepEqual(actual.shelves[1].ids, ["b", "a", "c", "d"]);
});

test("편성에서 대상이 사라지면 보이는 항목만 남기고 비거나 초기화되면 자동 편성으로 복귀한다", () => {
  const a = work("a", "same"), b = work("b", "same", 2);
  const sections = [shelf("boost", b, a)];
  const empty = { opening: [], later: [], revision: null };
  const feed = (opening: string[], later: string[]) => homeFeed(sections, [], new Set(), {
    christmas: empty, boost: { ...empty, opening, later },
  });
  assert.deepEqual(feed(["gone"], []), homeFeed(sections));
  assert.deepEqual(feed([], []), homeFeed(sections));
  const visible = feed(["blocked", "a"], ["expired", "b"]);
  assert.deepEqual(visible.shelves[0].ids, ["a", "b"]);
  assert.equal(visible.works.size, 2);
});

test("첫 화면의 빈자리 세 칸은 편성 사이에 나눠 신작부터 채우고, 나머지는 완성도순으로 잇는다", () => {
  const pins = Array.from({ length: 9 }, (_, i) => work("p" + i, "pin" + i));
  const fresh = work("fresh", "pin0", 9), sibling = work("fresh2", "pin0", 8);
  const good = work("good", "a"), fair = work("fair", "b"), thin = work("thin", "c"), good2 = work("good2", "a");
  const works = [fresh, sibling, good, good2, ...pins, fair, thin];
  const sections = [shelf("new", thin, fair, good), shelf("popular", ...pins, thin)];
  const feed = homeFeed(sections, pins, new Set(), undefined, { works, fresh: [fresh, sibling] });
  assert.deepEqual(feed.ids, [
    "p0", "p1", "p2", "fresh", "p3", "p4", "p5", "good", "p6", "p7", "p8", "fair",
    "fresh2", "good2", "thin",
  ]);
  assert.equal(feed.firstCount, 12);
  // 줄별 순서는 바꾸지 않는다.
  assert.deepEqual(feed.shelves[0].ids, ["thin", "fair", "good"]);
});

test("첫 화면을 다 채운 편성은 그대로 두고, 빈자리가 하나면 마지막 칸에만 신작을 넣는다", () => {
  const pins = Array.from({ length: 12 }, (_, i) => work("p" + i, "pin" + i));
  const fresh = work("fresh", "new");
  const picks = { works: [fresh, ...pins], fresh: [fresh] };
  assert.deepEqual(homeFeed([], pins, new Set(), undefined, picks).ids, [...pins.map(c => c.id), "fresh"]);
  const eleven = pins.slice(0, 11);
  assert.deepEqual(homeFeed([], eleven, new Set(), undefined, { ...picks, works: [fresh, ...eleven] }).ids,
    [...eleven.map(c => c.id), "fresh"]);
});

test("더보기로 옮긴 작품은 신작이어도 첫 화면에 오르지 않고 개인 추천은 완성도보다 앞선다", () => {
  const later = work("later", "a"), mine = work("mine", "b"), best = work("best", "c");
  const feed = homeFeed([shelf("recommend", mine)], [later], new Set(["later"]), undefined,
    { works: [later, best, mine], fresh: [later] });
  assert.deepEqual(feed.ids, ["mine", "best", "later"]);
  assert.equal(feed.firstCount, 2);
});

test("완성도순 목록에 들지 못한 신작도 첫 화면에 나오고 더보기 순서는 완성도순으로 유지한다", () => {
  const old = Array.from({ length: 14 }, (_, i) => work(`old${i}`, `m${i}`));
  const [fresh, second] = [work("fresh", "n1", 9), work("second", "n1", 8)];
  const feed = homeFeed([], [], new Set(), undefined, { works: old, fresh: [fresh, second] });
  assert.equal(feed.ids[0], "fresh");
  assert.equal(feed.works.get("second")?.name, "second");
  assert.deepEqual(feed.ids.slice(1), [...old.map(c => c.id), "second"]);
});

test("볼 수 있는 작품이 없는 묶음은 줄로 남지 않는다", () => {
  const feed = homeFeed([shelf("exclusive"), shelf("boost"), shelf("popular", work("a", "1"))]);
  assert.deepEqual(feed.shelves.map(s => s.id), ["popular"]);
  assert.deepEqual(homeFeed([shelf("contest")]).shelves, []);
});

test("가로 줄은 위에서 덜 보인 작품부터 세우고, 순위·편성 줄의 순서와 줄마다의 작품은 그대로 둔다", () => {
  const rows = rowSpread();
  const popular = ["a", "b", "c", "d", "e", "f", "g"];
  assert.deepEqual(rows.keep(popular), popular);
  // 처음 보이는 여섯 편만 '이미 보였다'로 센다. 같은 횟수끼리는 원래 순서를 지킨다.
  assert.deepEqual(rows.spread(["a", "x", "g", "b", "y"]), ["x", "g", "y", "a", "b"]);
  // 두 번 보인 a·b는 한 번 보인 c·x보다 뒤로 간다.
  assert.deepEqual(rows.spread(["a", "c", "z", "b", "x"]), ["z", "c", "x", "a", "b"]);
  // 순위 줄은 앞에서 몇 번 보였든 순서를 바꾸지 않는다.
  assert.deepEqual(rows.keep(["b", "a", "z"]), ["b", "a", "z"]);
});
