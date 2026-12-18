import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPairingBrowse } from "./pairing-browse";

describe("홈 취향 선택창을 열기 전 탐색량", () => {
  it("처음에는 묻지 않고 서로 다른 작품 두 편을 열어야 한다", () => {
    const browse = createPairingBrowse();
    assert.equal(browse.ready, false);
    browse.viewWork("a");
    browse.viewWork("a");
    assert.equal(browse.ready, false);
    browse.viewWork("b");
    assert.equal(browse.ready, true);
  });

  it("세로로 두 화면을 내려야 하고 같은 구간을 왕복해도 더하지 않는다", () => {
    const browse = createPairingBrowse();
    const page = {};
    for (const y of [-30, 0, 800, 400, 800, 1599]) {
      browse.scroll(page, y, 800);
      assert.equal(browse.ready, false);
    }
    browse.scroll(page, 1600, 800);
    assert.equal(browse.ready, true);
  });

  it("여러 작품 줄과 홈 세로 이동은 각 화면 크기에 맞춰 합산한다", () => {
    const browse = createPairingBrowse();
    const page = {}, row1 = {}, row2 = {};
    browse.scroll(row1, 300, 0);
    browse.scroll(row1, 200, 400);
    browse.scroll(row2, 400, 800);
    browse.scroll(row1, 180, 400);
    browse.viewWork("a");
    assert.equal(browse.ready, false);
    browse.scroll(page, 900, 900);
    assert.equal(browse.ready, true);
  });
});
