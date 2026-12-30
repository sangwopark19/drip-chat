import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activeTabHref,
  countsTowardChatStats,
  discoverTabs,
  filterHref,
  toggleTagHref,
  kstDayStart,
  MAX_SELECTED_TAGS,
  mergeTags,
  parseSelectedTags,
  pickRising,
  pinnedTagOf,
  stockedTabs,
  tagsHref,
} from "@/lib/discover";

describe("대화 수에 세는 사람", () => {
  it("다른 이용자의 대화만 세고, 제작자 본인과 운영 계정은 세지 않는다", () => {
    assert.equal(countsTowardChatStats({ id: "u1", role: "user" }, "creator"), true);
    assert.equal(countsTowardChatStats({ id: "creator", role: "user" }, "creator"), false);
    assert.equal(countsTowardChatStats({ id: "admin1", role: "admin" }, "creator"), false);
  });
});

describe("오늘(한국 시간) 집계 시작", () => {
  it("한국 시간 0시로 자른다", () => {
    // 10-27 09:30 KST → 10-27 0시 KST
    assert.equal(kstDayStart(new Date("2026-10-27T00:30:00Z")).toISOString(), "2026-10-26T15:00:00.000Z");
    // 10-27 23:59:59 KST는 아직 10-27
    assert.equal(kstDayStart(new Date("2026-10-27T14:59:59Z")).toISOString(), "2026-10-26T15:00:00.000Z");
    // 10-28 0시 KST부터 새 날
    assert.equal(kstDayStart(new Date("2026-10-27T15:00:00Z")).toISOString(), "2026-10-27T15:00:00.000Z");
  });
});

describe("급상승 신작 고르기", () => {
  const rows = (scores: number[]) => scores.map((score, i) => ({ id: `c${i}`, score }));

  it("최근 하루 대화가 없는 신작은 빼고, 남은 후보를 섞어 정해진 수만 고른다", () => {
    const picked = pickRising(rows([9, 7, 0, 5, 3, 0, 1]), 3, () => 0);
    assert.equal(picked.length, 3);
    for (const c of picked) assert.ok(c.score > 0);
    // random이 늘 0이면 맨 앞 후보가 맨 뒤로 밀리며 순서가 바뀐다
    assert.deepEqual(
      picked.map((c) => c.id),
      ["c1", "c3", "c4"],
    );
  });

  it("후보가 적으면 있는 만큼, 대화가 있는 신작이 없으면 빈 목록(섹션 숨김)", () => {
    assert.deepEqual(new Set(pickRising(rows([4, 2]), 10).map((c) => c.id)), new Set(["c0", "c1"]));
    assert.deepEqual(pickRising(rows([0, 0]), 10), []);
    assert.deepEqual(pickRising([], 10), []);
  });

  it("받은 목록을 바꾸지 않는다", () => {
    const input = rows([3, 2, 1]);
    pickRising(input, 2, () => 0.5);
    assert.deepEqual(
      input.map((c) => c.id),
      ["c0", "c1", "c2"],
    );
  });
});

describe("탐색 탭", () => {
  it("오늘 신작은 신작 바로 뒤에 있다", () => {
    const hrefs = discoverTabs(null).map((t) => t.href);
    assert.equal(hrefs[hrefs.indexOf("/new") + 1], "/today");
  });

  it("고정 태그는 맨 끝에 이벤트 탭으로 붙고, 다른 탭 위치는 그대로다", () => {
    const base = discoverTabs(null);
    const pinned = discoverTabs("순애");
    assert.equal(pinned.length, base.length + 1);
    assert.deepEqual(pinned.slice(0, -1), base);
    assert.deepEqual(pinned.at(-1), { href: `/tags/${encodeURIComponent("순애")}`, label: "순애", event: true });
    assert.equal(base.some((t) => t.event), false);
  });

  it("성인 탭은 성인 콘텐츠를 노출할 때만 기본 탭 뒤, 고정 태그 앞에 붙는다", () => {
    const hidden = discoverTabs("순애");
    const shown = discoverTabs("순애", { adult: true });
    assert.equal(hidden.some((t) => t.adult || t.href === "/adult"), false);
    assert.equal(discoverTabs(null).some((t) => t.href === "/adult"), false);
    assert.equal(shown.length, hidden.length + 1);
    assert.deepEqual(shown.at(-2), { href: "/adult", label: "짜릿한", adult: true });
    assert.deepEqual(shown.at(-1), hidden.at(-1));
    assert.deepEqual(shown.slice(0, -2), hidden.slice(0, -1));
  });

  it("설정 값이 비었으면 고정 탭이 없다", () => {
    assert.equal(pinnedTagOf(""), null);
    assert.equal(pinnedTagOf("   "), null);
    assert.equal(pinnedTagOf(undefined), null);
    assert.equal(pinnedTagOf(" 순애 "), "순애");
  });

  it("고정 태그 목록에서는 고정 탭만, 다른 태그 목록에서는 태그 탭이 활성이다", () => {
    const tabs = discoverTabs("순애");
    const pinnedHref = tabs.at(-1)!.href;
    assert.equal(activeTabHref(tabs, pinnedHref), pinnedHref);
    assert.equal(activeTabHref(tabs, "/tags/순애"), pinnedHref);
    assert.equal(activeTabHref(tabs, `/tags/${encodeURIComponent("혐관")}`), "/tags");
    assert.equal(activeTabHref(tabs, "/tags"), "/tags");
    // 고정하지 않았으면 같은 경로도 태그 탭
    assert.equal(activeTabHref(discoverTabs(null), pinnedHref), "/tags");
  });

  it("오늘 신작과 신작, 카테고리 상세를 구분하고, 탐색 탭이 아닌 경로는 활성이 없다", () => {
    const tabs = discoverTabs(null);
    assert.equal(activeTabHref(tabs, "/today"), "/today");
    assert.equal(activeTabHref(tabs, "/new"), "/new");
    assert.equal(activeTabHref(tabs, "/"), "/");
    assert.equal(activeTabHref(tabs, "/category/rofan"), "/categories");
    assert.equal(activeTabHref(tabs, "/me"), null);
    // 잘못 인코딩된 경로도 오류 없이 처리한다
    assert.equal(activeTabHref(tabs, "/tags/%E0"), "/tags");
  });
});

describe("작품이 적은 탐색 탭 감추기", () => {
  const tabs = discoverTabs("순애", { adult: true });
  const hrefs = (list: typeof tabs) => list.map((t) => t.href);

  it("네 편보다 적은 탭만 빼고, 세지 않는 탭과 지금 보는 탭은 남긴다", () => {
    const counts = { "/bl": 4, "/hl": 3, "/gl": 0, "/romance": 12, "/new": 9, "/today": 1, "/drip-only": 4, "/official": 2 };
    assert.deepEqual(hrefs(stockedTabs(tabs, counts, 4, "/")), [
      "/", "/bl", "/romance", "/ranking", "/new", "/drip-only", "/categories", "/tags", "/adult", `/tags/${encodeURIComponent("순애")}`,
    ]);
    assert.ok(hrefs(stockedTabs(tabs, counts, 4, "/today")).includes("/today"));
  });

  it("수를 읽지 못했으면 모든 탭을 보인다", () => {
    assert.deepEqual(stockedTabs(tabs, null, 4, null), tabs);
  });
});

describe("대소문자만 다른 태그", () => {
  it("많이 쓴 이름 하나로 합치고 수를 더해 다시 줄 세운다", () => {
    const rows = [{ name: "순애", count: 5 }, { name: "BL", count: 4 }, { name: "집착", count: 4 }, { name: "bl", count: 3 }];
    assert.deepEqual(mergeTags(rows), [{ name: "BL", count: 7 }, { name: "순애", count: 5 }, { name: "집착", count: 4 }]);
    assert.equal(rows[1].count, 4);
  });

  it("주소에 같은 태그가 두 번 있으면 하나만 고르고, 다른 표기로 눌러도 해제된다", () => {
    assert.deepEqual(parseSelectedTags("BL,bl,집착"), ["BL", "집착"]);
    assert.equal(toggleTagHref(["bl", "집착"], "BL"), tagsHref(["집착"]));
  });
});

describe("태그 여러 개 고르기 주소", () => {
  it("고른 태그 값에서 빈 값·30자 넘는 값·중복을 빼고 최대 개수까지만 남긴다", () => {
    assert.deepEqual(parseSelectedTags(" 혐관 ,,집착, 혐관"), ["혐관", "집착"]);
    assert.deepEqual(parseSelectedTags(`${"가".repeat(31)},순애`), ["순애"]);
    assert.deepEqual(parseSelectedTags(["혐관"]), []);
    assert.equal(parseSelectedTags("a,b,c,d,e,f,g").length, MAX_SELECTED_TAGS);
  });

  it("고른 태그가 없으면 /tags, 있으면 쿼리 주소이고 기본 정렬은 생략한다", () => {
    assert.equal(tagsHref([]), "/tags");
    assert.equal(tagsHref([], "likes"), "/tags");
    assert.equal(tagsHref(["혐관"], "popular"), `/tags?selected=${encodeURIComponent("혐관")}`);
    assert.equal(tagsHref(["a", "b"], "likes"), "/tags?selected=a%2Cb&sort=likes");
  });
});

describe("탐색 조건 연속 선택", () => {
  it("응답을 기다리는 중 고른 기간에 다른 장르를 더하고 기본값은 주소에서 뺀다", () => {
    const weekly = filterHref("/ranking", { period: "month" }, "period", "week");
    const params = Object.fromEntries(new URL(weekly, "https://example.org").searchParams);
    assert.equal(filterHref("/ranking", params, "pairing", "bl"), "/ranking?period=week&pairing=bl");
    assert.equal(filterHref("/ranking", params, "period", null), "/ranking");
    assert.deepEqual(params, { period: "week" });
  });

  it("정렬을 바꾸면 소재를 유지하고 장르를 바꾸면 소재를 해제한다", () => {
    const params = { pairing: "bl", tag: "첫눈" };
    assert.equal(filterHref("/romance", params, "sort", "likes"), "/romance?pairing=bl&tag=" + encodeURIComponent("첫눈") + "&sort=likes");
    assert.equal(filterHref("/romance", params, "pairing", "gl"), "/romance?pairing=gl");
  });

  it("태그 조합은 가장 최근 다섯 개까지 유지하고 마지막 해제 시 정렬도 지운다", () => {
    assert.equal(toggleTagHref(["a"], "b", "likes"), tagsHref(["a", "b"], "likes"));
    assert.equal(toggleTagHref(["a", "b", "c", "d", "e"], "f"), tagsHref(["b", "c", "d", "e", "f"]));
    assert.equal(toggleTagHref(["a"], "a", "likes"), "/tags");
  });
});
