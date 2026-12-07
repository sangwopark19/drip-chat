import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COMPRESS_MAX_SIDE,
  compressionPlan,
  encodeCandidates,
  isAnimatedImage,
  isCompressibleType,
  keepCompressed,
  renameForType,
} from "./image-compress";

/* 업로드 전 이미지 줄이기 판단. 실행: pnpm test */

const MB = 1024 * 1024;
const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("줄일지 판단 (compressionPlan)", () => {
  it("JPEG·PNG·WebP만 줄이고 GIF와 움직이는 이미지는 그대로 둔다", () => {
    assert.equal(isCompressibleType("image/gif"), false);
    assert.equal(compressionPlan({ type: "image/gif", size: 4 * MB, width: 4000, height: 3000 }), null);
    assert.equal(compressionPlan({ type: "image/webp", size: 4 * MB, width: 4000, height: 3000, animated: true }), null);
  });

  it("긴 변 2048px 이하이고 1.5MB 이하면 줄이지 않는다", () => {
    assert.equal(compressionPlan({ type: "image/jpeg", size: 1.5 * MB, width: 2048, height: 1024 }), null);
  });

  it("긴 변이 2048px를 넘으면 비율을 지켜 긴 변 2048px로 줄인다", () => {
    assert.deepEqual(compressionPlan({ type: "image/png", size: 800 * 1024, width: 4096, height: 3072 }), { width: 2048, height: 1536 });
    assert.deepEqual(compressionPlan({ type: "image/jpeg", size: 1 * MB, width: 1000, height: 5000 }), { width: 410, height: COMPRESS_MAX_SIDE });
  });

  it("크기는 작아도 1.5MB를 넘으면 같은 크기로 다시 인코딩한다", () => {
    assert.deepEqual(compressionPlan({ type: "image/png", size: 2 * MB, width: 1200, height: 800 }), { width: 1200, height: 800 });
  });

  it("크기를 읽지 못하면 줄이지 않는다", () => {
    assert.equal(compressionPlan({ type: "image/png", size: 3 * MB, width: 0, height: 0 }), null);
  });
});

describe("움직이는 이미지 찾기 (isAnimatedImage)", () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const chunk = (type: string, length = 0) => [...[0, 0, 0, length], ...[...type].map((c) => c.charCodeAt(0)), ...new Array(length).fill(0), 0, 0, 0, 0];

  it("PNG는 IDAT 앞에 acTL이 있으면 움직이는 PNG다", () => {
    assert.equal(isAnimatedImage(bytes(png, chunk("IHDR", 13), chunk("acTL", 8), chunk("IDAT", 4)), "image/png"), true);
    assert.equal(isAnimatedImage(bytes(png, chunk("IHDR", 13), chunk("IDAT", 4)), "image/png"), false);
  });

  it("IDAT 앞 메타데이터가 받은 앞부분보다 길면 판단하지 않는다 (null)", () => {
    const size = 70_000;
    const big = [(size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff, ..."iTXt".split("").map((c) => c.charCodeAt(0))];
    const full = bytes(png, chunk("IHDR", 13), big, new Array(size).fill(0), [0, 0, 0, 0], chunk("acTL", 8), chunk("IDAT", 4));
    assert.equal(isAnimatedImage(full, "image/png"), true);
    assert.equal(isAnimatedImage(full.slice(0, 64 * 1024), "image/png"), null);
  });

  it("WebP는 VP8X 애니메이션 표시나 ANIM 청크가 있으면 움직이는 WebP다", () => {
    const header = (fourcc: string, flags: number) => bytes("RIFF", [0, 0, 0, 0], "WEBP", fourcc, [10, 0, 0, 0], [flags, 0, 0, 0]);
    assert.equal(isAnimatedImage(header("VP8X", 0x02), "image/webp"), true);
    assert.equal(isAnimatedImage(header("VP8X", 0x10), "image/webp"), false);
    assert.equal(isAnimatedImage(bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8 ", [0, 0, 0, 0]), "image/webp"), false);
    assert.equal(isAnimatedImage(bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8X", [10, 0, 0, 0], new Array(10).fill(0), "ANIM"), "image/webp"), true);
  });

  it("JPEG는 늘 정지 이미지로 본다", () => {
    assert.equal(isAnimatedImage(bytes([0xff, 0xd8, 0xff]), "image/jpeg"), false);
  });
});

describe("인코딩 형식과 결과 고르기", () => {
  it("WebP가 먼저고, 못 만들면 투명이 있으면 PNG, 없으면 JPEG", () => {
    assert.deepEqual(encodeCandidates(true), ["image/webp", "image/png"]);
    assert.deepEqual(encodeCandidates(false), ["image/webp", "image/jpeg"]);
  });

  it("원본보다 작을 때만 바꾼다", () => {
    assert.equal(keepCompressed(2 * MB, MB), true);
    assert.equal(keepCompressed(MB, MB), false);
    assert.equal(keepCompressed(MB, 2 * MB), false);
    assert.equal(keepCompressed(MB, 0), false);
  });

  it("확장자를 새 형식에 맞춘다", () => {
    assert.equal(renameForType("photo.JPG", "image/webp"), "photo.webp");
    assert.equal(renameForType("그림.final.png", "image/jpeg"), "그림.final.jpg");
    assert.equal(renameForType("noext", "image/png"), "noext.png");
    assert.equal(renameForType(".png", "image/webp"), "image.webp");
  });
});
