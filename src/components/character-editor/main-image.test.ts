import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DraftImage } from "@/lib/validation/character";
import { promoteToMain, withMainImage } from "./main-image";

/*
 * 대표 이미지 교체 순수 함수 테스트.
 * 실행: pnpm test
 */

const images: DraftImage[] = [
  { id: "main", url: "/files/main.png", emotion: "기본", code: "main" },
  { id: "smile", url: "/files/smile.png", emotion: "웃음" },
  { id: "secret", url: "/files/secret.png", emotion: "고백", hidden: true, code: "confess" },
];

describe("promoteToMain", () => {
  test("고른 에셋과 원래 대표 이미지의 자리를 바꾼다", () => {
    const next = promoteToMain(images, 1);
    assert.deepEqual(
      next.map((i) => i.id),
      ["smile", "main", "secret"],
    );
    assert.equal(next[1].code, "main");
  });

  test("비공개 에셋을 대표로 올리면 공개로 바뀐다", () => {
    const next = promoteToMain(images, 2);
    assert.equal(next[0].id, "secret");
    assert.equal(next[0].hidden, undefined);
    assert.equal(next[0].code, "confess");
    assert.equal(next[2].id, "main");
  });

  test("대표 자신이나 없는 번호는 그대로 둔다", () => {
    assert.equal(promoteToMain(images, 0), images);
    assert.equal(promoteToMain(images, 3), images);
  });

  test("원본 배열을 바꾸지 않는다", () => {
    promoteToMain(images, 2);
    assert.equal(images[0].id, "main");
    assert.equal(images[2].hidden, true);
  });
});

describe("withMainImage", () => {
  test("새 이미지는 대표 이미지의 주소만 바꾸고 라벨·코드는 남긴다", () => {
    const next = withMainImage(images, "https://cdn.example.com/ai.png");
    assert.deepEqual(next[0], { id: "main", url: "https://cdn.example.com/ai.png", emotion: "기본", code: "main" });
    assert.equal(next.length, 3);
  });

  test("이미 에셋에 있는 이미지는 그 에셋을 대표로 올린다", () => {
    const next = withMainImage(images, "/files/smile.png");
    assert.deepEqual(
      next.map((i) => i.id),
      ["smile", "main", "secret"],
    );
  });

  test("지금 대표 이미지를 다시 고르면 그대로 둔다", () => {
    assert.equal(withMainImage(images, "/files/main.png"), images);
  });

  test("대표 이미지가 없으면 기본 라벨로 새로 만든다", () => {
    const next = withMainImage([], "/files/new.png");
    assert.equal(next.length, 1);
    assert.equal(next[0].url, "/files/new.png");
    assert.equal(next[0].emotion, "기본");
  });
});
