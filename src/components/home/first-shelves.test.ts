import assert from "node:assert/strict";
import { test } from "node:test";
import { mobilePopularOmissions } from "./first-shelves";

const shelf = (kind: string, ids: string) => ({ kind, items: [...ids].map(id => ({ id })) });
const guest = { signedIn: false, ad: false };

test("첫 두 신작과 겹치는 두 편만 건너뛰며 기존 인기 순서와 원본을 유지한다", () => {
  for (const kind of ["boost", "new", "trending", "rising"]) {
    const sections = [shelf(kind, "abcd"), shelf("popular", "baced")];
    const hidden = mobilePopularOmissions(sections, guest);
    assert.deepEqual(sections[1].items.filter(c => !hidden?.has(c.id)), shelf("popular", "ced").items);
    assert.deepEqual(sections, [shelf(kind, "abcd"), shelf("popular", "baced")]);
  }
});

test("첫 네 편이 다르면 뒤쪽에서 신작이 겹쳐도 그대로 둔다", () => {
  assert.equal(mobilePopularOmissions([shelf("boost", "abcd"), shelf("popular", "cdab")], guest), undefined);
  const hidden = mobilePopularOmissions([shelf("boost", "abcd"), shelf("popular", "cadb")], guest);
  assert.deepEqual([...hidden!], ["a"]);
});

test("작품이 부족하거나 첫 줄이 두 편 미만이면 어느 표지도 빼지 않는다", () => {
  for (const ids of ["", "a", "ab", "abc", "abcc"]) {
    assert.equal(mobilePopularOmissions([shelf("trending", "ab"), shelf("popular", ids)], guest), undefined);
  }
  assert.equal(mobilePopularOmissions([shelf("boost", "a"), shelf("popular", "abcd")], guest), undefined);
  assert.equal(mobilePopularOmissions([], guest), undefined);
});

test("회원·광고·순번·운영 기획전 및 다른 목록에는 적용하지 않는다", () => {
  const works = shelf("trending", "abc");
  const popular = shelf("popular", "abcd");
  assert.equal(mobilePopularOmissions([works, popular], { ...guest, signedIn: true }), undefined);
  assert.equal(mobilePopularOmissions([works, popular], { ...guest, ad: true }), undefined);
  assert.equal(mobilePopularOmissions([works, { ...popular, ranked: true }], guest), undefined);
  assert.equal(mobilePopularOmissions([shelf("contest", "abc"), popular], guest), undefined);
  assert.equal(mobilePopularOmissions([works, shelf("male_today", "abcd")], guest), undefined);
});
