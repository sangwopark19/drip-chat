import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DraftImage } from "@/lib/validation/character";
import { pruneSelection, removeSelected, selectionState, setSelectedHidden, toggleAll, toggleSelection } from "./asset-selection";

/* 캐릭터 에셋 일괄 선택. 실행: pnpm test */

const images: DraftImage[] = [
  { id: "cover", url: "/files/u/a/0.png", emotion: "표지" },
  { id: "a", url: "/files/u/a/1.png", emotion: "기쁨" },
  { id: "b", url: "/files/u/a/2.png", emotion: "슬픔", hidden: true },
  { id: "c", url: "/files/u/a/3.png", emotion: "화남" },
];

describe("선택 상태", () => {
  it("하나씩 고르고 풀며, 전체 선택은 모두 골랐을 때만 비운다", () => {
    let selected = toggleSelection(new Set(), "a");
    assert.equal(selectionState(selected, images), "some");
    selected = toggleSelection(selected, "a");
    assert.equal(selectionState(selected, images), "none");
    selected = toggleAll(new Set(["a"]), images);
    assert.equal(selectionState(selected, images), "all");
    assert.equal(toggleAll(selected, images).size, 0);
  });

  it("목록에서 사라진 이미지는 선택에서 뺀다", () => {
    assert.deepEqual([...pruneSelection(new Set(["a", "gone"]), images)], ["a"]);
  });
});

describe("일괄 공개·비공개", () => {
  it("고른 에셋만 바꾸고 바뀐 장수를 센다", () => {
    const result = setSelectedHidden(images, new Set(["a", "b"]), true);
    assert.deepEqual(result.images.map((i) => Boolean(i.hidden)), [false, true, true, false]);
    assert.equal(result.changed, 1);
    assert.equal(result.skippedCover, false);
    const opened = setSelectedHidden(result.images, new Set(["a", "b"]), false);
    assert.deepEqual(opened.images.map((i) => "hidden" in i), [false, false, false, false]);
    assert.equal(opened.changed, 2);
  });

  it("대표 이미지는 비공개로 바꾸지 않고 건너뛰었다고 알린다", () => {
    const result = setSelectedHidden(images, new Set(["cover", "c"]), true);
    assert.equal(result.images[0].hidden, undefined);
    assert.equal(result.images[3].hidden, true);
    assert.equal(result.skippedCover, true);
    assert.equal(setSelectedHidden(images, new Set(["cover"]), false).skippedCover, false);
  });
});

describe("일괄 삭제", () => {
  it("고른 에셋을 지우고 대표 이미지는 남긴다", () => {
    const result = removeSelected(images, new Set(["cover", "a", "c"]));
    assert.deepEqual(result.images.map((i) => i.id), ["cover", "b"]);
    assert.deepEqual(result.removed.map((i) => i.id), ["a", "c"]);
    assert.equal(result.skippedCover, true);
    assert.equal(removeSelected(images, new Set(["b"])).skippedCover, false);
  });
});
