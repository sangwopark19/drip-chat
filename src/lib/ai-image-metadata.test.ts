import assert from "node:assert/strict";
import { describe, test } from "node:test";
import sharp from "sharp";
import {
  AI_DIGITAL_SOURCE_TYPE,
  AI_IMAGE_DESCRIPTION,
  embedAiImageMetadata,
  hasAiImageMetadata,
  readImageXmp,
  sniffImageFormat,
} from "@/lib/ai-image-metadata";

/*
 * AI 이미지 파일의 'AI 생성' 메타데이터. sharp로 실제 파일을 만들어 넣고, 우리 코드가 아닌 sharp(libvips)로 다시 읽어
 * 다른 프로그램도 읽을 수 있는지와 그림이 한 픽셀도 바뀌지 않았는지 확인한다.
 * 실행: pnpm test
 */

/** 색이 고르게 섞인 시험 그림 (압축 결과가 한 색 덩어리가 되지 않게) */
function sampleImage(width: number, height: number, alpha: boolean) {
  const channels = alpha ? 4 : 3;
  const raw = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * channels;
      raw[at] = (x * 7) & 0xff;
      raw[at + 1] = (y * 5) & 0xff;
      raw[at + 2] = (x * y) & 0xff;
      if (alpha) raw[at + 3] = x < width / 2 ? 255 : 96;
    }
  }
  return sharp(raw, { raw: { width, height, channels } });
}

const pixels = async (bytes: Uint8Array) => (await sharp(bytes).ensureAlpha().raw().toBuffer()).toString("base64");

/** 넣은 뒤에도 그림·크기·알파가 그대로이고, sharp가 같은 XMP를 읽는지 */
async function assertMarked(original: Uint8Array, format: string, width: number, height: number) {
  const marked = embedAiImageMetadata(original);
  assert.ok(marked, "메타데이터를 넣지 못했어요");
  assert.equal(hasAiImageMetadata(original), false);
  assert.equal(hasAiImageMetadata(marked), true);

  const [before, after] = await Promise.all([sharp(original).metadata(), sharp(marked).metadata()]);
  assert.equal(after.format, format);
  assert.deepEqual([after.width, after.height, after.hasAlpha], [width, height, before.hasAlpha]);
  assert.ok(after.xmpAsString?.includes(`<Iptc4xmpExt:DigitalSourceType>${AI_DIGITAL_SOURCE_TYPE}</Iptc4xmpExt:DigitalSourceType>`));
  assert.ok(after.xmpAsString?.includes(AI_IMAGE_DESCRIPTION));
  assert.equal(await pixels(marked), await pixels(original), "그림이 바뀌었어요");

  // 두 번 넣어도 XMP가 겹쳐 쌓이지 않는다.
  assert.deepEqual(embedAiImageMetadata(marked), marked);
  return marked;
}

describe("AI 생성 메타데이터 넣기", () => {
  test("WebP 손실 압축(VP8): 확장 머리(VP8X)를 만들어 XMP를 넣고 그림 데이터는 그대로 둔다", async () => {
    const original = new Uint8Array(await sampleImage(321, 123, false).webp({ quality: 80 }).toBuffer());
    assert.equal(Buffer.from(original.subarray(12, 16)).toString(), "VP8 ");
    const marked = await assertMarked(original, "webp", 321, 123);
    // 원본 그림 청크가 바이트 그대로 들어 있다 (다시 인코딩하지 않았다).
    assert.ok(Buffer.from(marked).includes(Buffer.from(original.subarray(12))));
    assert.equal(Buffer.from(marked.subarray(12, 16)).toString(), "VP8X");
    assert.equal(marked.length % 2, 0);
    assert.equal(Buffer.from(marked).readUInt32LE(4), marked.length - 8);
  });

  test("WebP 무손실(VP8L)과 투명 배경: 알파 표시를 지킨다", async () => {
    const opaque = new Uint8Array(await sampleImage(64, 40, false).webp({ lossless: true }).toBuffer());
    assert.equal(Buffer.from(opaque.subarray(12, 16)).toString(), "VP8L");
    await assertMarked(opaque, "webp", 64, 40);

    const transparent = new Uint8Array(await sampleImage(64, 40, true).webp({ lossless: true }).toBuffer());
    const marked = await assertMarked(transparent, "webp", 64, 40);
    assert.equal((await sharp(marked).metadata()).hasAlpha, true);
  });

  test("WebP 확장 형식(VP8X): 이미 있는 EXIF·알파 청크를 지키고 XMP 표시만 켠다", async () => {
    const withExif = new Uint8Array(
      await sampleImage(90, 60, true)
        .webp({ quality: 80 })
        .withExif({ IFD0: { Copyright: "areun test" } })
        .toBuffer(),
    );
    assert.equal(Buffer.from(withExif.subarray(12, 16)).toString(), "VP8X");
    const marked = await assertMarked(withExif, "webp", 90, 60);
    const meta = await sharp(marked).metadata();
    assert.ok(meta.exif?.length, "EXIF가 사라졌어요");
    assert.equal(meta.hasAlpha, true);
  });

  test("sharp로 자른 WebP(4:3 가운데 자르기 결과)에도 들어간다", async () => {
    const cropped = new Uint8Array(await sampleImage(300, 200, false).extract({ left: 17, top: 0, width: 266, height: 200 }).webp({ quality: 90 }).toBuffer());
    await assertMarked(cropped, "webp", 266, 200);
  });

  test("PNG: 그림 머리(IHDR) 바로 뒤에 iTXt로 넣는다", async () => {
    const original = new Uint8Array(await sampleImage(50, 70, true).png().toBuffer());
    const marked = await assertMarked(original, "png", 50, 70);
    assert.equal(Buffer.from(marked.subarray(12, 16)).toString(), "IHDR");
    assert.equal(Buffer.from(marked.subarray(37, 41)).toString(), "iTXt");
  });

  test("JPEG: JFIF 머리 뒤에 APP1 조각으로 넣는다", async () => {
    const original = new Uint8Array(await sampleImage(80, 48, false).jpeg({ quality: 85 }).toBuffer());
    const marked = await assertMarked(original, "jpeg", 80, 48);
    assert.deepEqual([...marked.subarray(0, 2)], [0xff, 0xd8]);
  });

  test("모의 이미지(SVG): metadata 요소로 넣고 그림 내용은 그대로 둔다", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="100%" height="100%" fill="#333"/></svg>';
    const marked = embedAiImageMetadata(new TextEncoder().encode(svg));
    assert.ok(marked);
    const text = new TextDecoder().decode(marked);
    assert.ok(text.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><metadata><x:xmpmeta'));
    assert.ok(text.endsWith('</metadata><rect width="100%" height="100%" fill="#333"/></svg>'));
    assert.equal(hasAiImageMetadata(marked), true);
    assert.deepEqual(embedAiImageMetadata(marked), marked);
  });

  test("모르는 형식이나 깨진 파일은 null을 돌려준다 (부르는 쪽이 표시 없이 저장됐다고 남긴다)", async () => {
    assert.equal(embedAiImageMetadata(new Uint8Array([1, 2, 3, 4])), null);
    assert.equal(embedAiImageMetadata(new TextEncoder().encode("GIF89a........")), null);
    const webp = new Uint8Array(await sampleImage(32, 32, false).webp().toBuffer());
    // 청크 길이가 파일보다 길다 (전송 중 잘린 파일)
    assert.equal(embedAiImageMetadata(webp.subarray(0, webp.length - 9)), null);
    assert.equal(hasAiImageMetadata(new Uint8Array([1, 2, 3, 4])), false);
  });

  test("파일 머리로 형식을 알아낸다", async () => {
    assert.equal(sniffImageFormat(new Uint8Array(await sampleImage(8, 8, false).webp().toBuffer())), "webp");
    assert.equal(sniffImageFormat(new Uint8Array(await sampleImage(8, 8, false).png().toBuffer())), "png");
    assert.equal(sniffImageFormat(new Uint8Array(await sampleImage(8, 8, false).jpeg().toBuffer())), "jpeg");
    assert.equal(sniffImageFormat(new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>')), "svg");
    assert.equal(sniffImageFormat(new TextEncoder().encode("<html><svg/></html>")), null);
  });

  test("다른 프로그램이 넣은 XMP는 우리 것으로 바꿔 끼운다 (XMP 청크가 둘이 되지 않는다)", async () => {
    const foreign = new Uint8Array(
      await sampleImage(40, 40, false).webp().withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><other/></x:xmpmeta>').toBuffer(),
    );
    assert.ok(readImageXmp(foreign)?.includes("<other/>"));
    const marked = embedAiImageMetadata(foreign);
    assert.ok(marked);
    assert.equal(Buffer.from(marked).toString("latin1").split("XMP ").length - 1, 1);
    assert.equal(readImageXmp(marked)?.includes("<other/>"), false);
    assert.equal(hasAiImageMetadata(marked), true);
  });
});
