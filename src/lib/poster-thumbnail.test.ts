import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { embedAiImageMetadata, hasAiImageMetadata } from "@/lib/ai-image-metadata";
import { UPLOAD_MAX_BYTES } from "@/lib/config";
import { isPosterPath, posterPreview } from "./poster-url";
import { loadPoster, posterThumbnail } from "./poster-thumbnail";

const prefix = "https://example.org/storage/v1/object/public/uploads/u/";
const path = "abcdef0123456789/AbCd_efg12345-67.webp";

test("공개 업로드 원본 주소 한 개에만 고정 규격 미리보기를 연결한다", () => {
  assert.equal(posterPreview(prefix + path, prefix), "/api/posters/" + path);
  for (const src of ["/seed/a.jpg", prefix + path + "?w=40", "https://external.org/" + path, prefix.replace("/u/", "/gen/") + path]) {
    assert.equal(posterPreview(src, prefix), src);
  }
  for (const key of ["../" + path, path + "/foo", "a/b.jpg", path + ".svg", "https://example.org/" + path, path.replace("/", "%2F")]) {
    assert.equal(isPosterPath(key), false);
  }
});

test("움직이는 표지는 첫 프레임만, AI 표시가 있는 업로드는 표시를 유지한다", async () => {
  const pixels = Buffer.concat([Buffer.alloc(600 * 800 * 3, 255), Buffer.alloc(600 * 800 * 3)]);
  const animation = await sharp(pixels, { raw: { width: 600, height: 1600, pageHeight: 800, channels: 3 } })
    .gif({ delay: [100, 100] }).toBuffer();
  assert.equal((await sharp(animation).metadata()).pages, 2);
  const preview = await posterThumbnail(animation);
  assert.ok(preview);
  const meta = await sharp(preview).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height, meta.pages ?? 1], ["webp", 384, 512, 1]);
  assert.ok((await sharp(preview).stats()).channels[0].mean > 245);
  const marked = await posterThumbnail(embedAiImageMetadata(preview)!);
  assert.ok(marked && hasAiImageMetadata(marked));
  assert.equal(await posterThumbnail(new Uint8Array(UPLOAD_MAX_BYTES + 1)), null);
  assert.equal(await posterThumbnail(Buffer.from("<svg/>")), null);
});

test("인증 없이 동일 공개 파일을 한 번만 읽고 용량이 확인되지 않으면 변환하지 않는다", async t => {
  process.env.STORAGE_DRIVER = "supabase";
  process.env.SUPABASE_URL = "https://example.org";
  process.env.SUPABASE_STORAGE_BUCKET = "uploads";
  const read = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, prefix + path);
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, "error");
    return new Response("unavailable");
  });
  assert.equal(await loadPoster("../" + path), null);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(await Promise.all([loadPoster(path), loadPoster(path)]), [null, null]);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(await loadPoster(path), null);
  assert.equal(read.mock.callCount(), 2);
});
