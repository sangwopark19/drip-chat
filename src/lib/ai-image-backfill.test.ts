import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, mock, test } from "node:test";
import { S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import {
  backfillAiImageMetadata,
  backupTo,
  directoryStore,
  readBackup,
  restoreAiImageBackfill,
  samePixels,
  walkFiles,
  type BackfillStore,
} from "@/lib/ai-image-backfill";
import { embedAiImageMetadata, hasAiImageMetadata } from "@/lib/ai-image-metadata";
import { createStorage } from "@/lib/storage";

/*
 * 이미 저장된 AI 이미지 보정(lib/ai-image-backfill.ts, 실행은 scripts/ops/backfill-ai-image-metadata.ts).
 * 로컬 저장소에 sharp로 만든 실제 파일을 두고 미리보기·실행·다시 실행·되돌리기를 돌려, 표시가 없는 파일에만 들어가고
 * 그림이 한 픽셀도 바뀌지 않는지 본다. 저장소 읽기(get·folders)는 드라이버별로 따로 확인한다. 실행: pnpm test
 */

/** 색이 고르게 섞인 시험 그림 (압축 결과가 한 색 덩어리가 되지 않게) */
function sampleImage(width: number, height: number, alpha = false) {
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

/** API 키 없이 돌릴 때 앱이 저장하는 모의 이미지와 같은 꼴 (lib/ai/venice-media.ts mockImage) */
const MOCK_SVG = new TextEncoder().encode(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(20,70%,45%)"/><stop offset="1" stop-color="hsl(80,70%,25%)"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<text x="50%" y="46%" fill="#fff" font-size="57" font-family="sans-serif" text-anchor="middle">모의 이미지</text>
</svg>`,
);

const bytesOf = async (image: ReturnType<typeof sharp>) => new Uint8Array(await image.toBuffer());

/** 폴더 아래 모든 파일의 내용 (경로 → base64). 실행 앞뒤를 통째로 비교한다 */
async function snapshot(root: string) {
  const out: Record<string, string> = {};
  const visit = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await visit(full);
      else out[path.relative(root, full)] = (await readFile(full)).toString("base64");
    }
  };
  await visit(root);
  return out;
}

describe("저장된 AI 이미지 보정: 로컬 저장소 gen/", () => {
  let root = "";
  let backupDir = "";
  let store: BackfillStore;
  /** 처음에 넣어 둔 파일 (키 → 바이트) */
  const original: Record<string, Uint8Array> = {};
  /** 표시가 없어 넣어야 하는 파일과 그 형식 */
  const TARGETS: Record<string, string> = {
    "gen/userA/b1-0-aaaaaa.webp": "webp",
    "gen/userA/b1-1-bbbbbb.webp": "webp",
    "gen/userA/b2-0-cccccc.webp": "png",
    "gen/userB/b3-0-dddddd.webp": "jpeg",
    "gen/userB/b4-0-eeeeee.svg": "svg",
  };
  const MARKED = "gen/userB/b5-0-ffffff.webp";
  const BROKEN = "gen/userB/b6-0-gggggg.webp";
  const UNKNOWN = "gen/userC/note.txt";
  const UPLOAD = "u/userA/upload.webp";

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "areun-backfill-"));
    backupDir = await mkdtemp(path.join(tmpdir(), "areun-backfill-backup-"));
    process.env.STORAGE_LOCAL_DIR = root;
    store = createStorage("local");

    const lossy = await bytesOf(sampleImage(321, 123).webp({ quality: 80 }));
    Object.assign(original, {
      "gen/userA/b1-0-aaaaaa.webp": lossy,
      "gen/userA/b1-1-bbbbbb.webp": await bytesOf(sampleImage(64, 48, true).webp({ lossless: true })),
      // Venice가 PNG·JPEG로 돌려준 그림도 .webp 이름으로 저장된다. 형식은 파일 머리로 알아낸다.
      "gen/userA/b2-0-cccccc.webp": await bytesOf(sampleImage(40, 30, true).png()),
      "gen/userB/b3-0-dddddd.webp": await bytesOf(sampleImage(120, 90).jpeg({ quality: 85 })),
      "gen/userB/b4-0-eeeeee.svg": MOCK_SVG,
      [MARKED]: embedAiImageMetadata(await bytesOf(sampleImage(50, 50).webp({ quality: 70 })))!,
      // 머리에 적힌 길이보다 짧게 잘린 파일
      [BROKEN]: lossy.slice(0, 200),
      [UNKNOWN]: new TextEncoder().encode("그림이 아닌 파일"),
      // 기기에서 올린 이미지는 만든 방법을 알 수 없어 보정 대상이 아니다.
      [UPLOAD]: await bytesOf(sampleImage(30, 30).webp({ quality: 80 })),
    });
    for (const [key, bytes] of Object.entries(original)) {
      await mkdir(path.dirname(path.join(root, key)), { recursive: true });
      await writeFile(path.join(root, key), bytes);
    }
  });
  after(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(backupDir, { recursive: true, force: true });
  });

  const stored = async (key: string) => new Uint8Array(await readFile(path.join(root, key)));

  test("gen/ 아래 사용자 폴더까지 훑고 다른 폴더(u/)는 보지 않는다", async () => {
    assert.deepEqual(await store.folders("gen/"), ["gen/userA/", "gen/userB/", "gen/userC/"]);
    assert.deepEqual(await walkFiles(store, "gen/"), Object.keys(original).filter((k) => k.startsWith("gen/")).sort());
    assert.deepEqual(await walkFiles(store, "gen/userA/"), Object.keys(original).filter((k) => k.startsWith("gen/userA/")).sort());
    // 없는 폴더는 빈 목록
    assert.deepEqual(await walkFiles(store, "gen/nobody/"), []);
  });

  test("미리보기(기본): 대상 수·형식별 수·넣을 수 없는 파일만 알려 주고 아무것도 쓰지 않는다", async () => {
    const before = await snapshot(root);
    const report = await backfillAiImageMetadata(store, "gen/", { backup: backupTo(backupDir) });

    assert.equal(report.applied, false);
    assert.equal(report.scanned, 8);
    assert.equal(report.already, 1);
    assert.deepEqual(report.targets.map((t) => [t.key, t.format]), Object.entries(TARGETS));
    assert.deepEqual(report.byFormat, { webp: 2, png: 1, jpeg: 1, svg: 1 });
    assert.deepEqual(report.unmarkable.map((u) => u.key), [BROKEN, UNKNOWN]);
    assert.match(report.unmarkable[0].reason, /파일 구조를 읽지 못했어요/);
    assert.match(report.unmarkable[1].reason, /이미지 형식을 알 수 없어요/);
    assert.deepEqual([report.gone, report.errors], [0, []]);

    assert.deepEqual(await snapshot(root), before, "미리보기가 파일을 바꿨어요");
    assert.deepEqual(await readdir(backupDir), [], "미리보기가 백업을 남겼어요");
  });

  test("실행(apply): 표시가 없는 파일에만 넣고, 그림은 그대로이며, 원본을 백업에 남긴다", async () => {
    const seen: string[] = [];
    const report = await backfillAiImageMetadata(store, "gen/", {
      apply: true,
      backup: backupTo(backupDir),
      onResult: (r, done, total) => seen.push(`${done}/${total} ${r.status}`),
    });

    assert.equal(report.applied, true);
    assert.deepEqual(report.targets.map((t) => t.key), Object.keys(TARGETS));
    assert.deepEqual(report.byFormat, { webp: 2, png: 1, jpeg: 1, svg: 1 });
    assert.deepEqual(report.unmarkable.map((u) => u.key), [BROKEN, UNKNOWN]);
    assert.deepEqual(report.errors, []);
    assert.equal(seen.length, 8);
    assert.ok(seen.some((s) => s.startsWith("8/8 ")));

    for (const [key, format] of Object.entries(TARGETS)) {
      const now = await stored(key);
      assert.equal(hasAiImageMetadata(original[key]), false);
      assert.equal(hasAiImageMetadata(now), true, `${key}에 표시가 없어요`);
      assert.ok(now.length > original[key].length);
      assert.equal(await samePixels(original[key], now), true, `${key}의 그림이 바뀌었어요`);
      const [was, is] = await Promise.all([sharp(original[key]).metadata(), sharp(now).metadata()]);
      assert.equal(is.format, format);
      assert.deepEqual([is.width, is.height, is.hasAlpha], [was.width, was.height, was.hasAlpha]);
    }
    // 이미 표시가 있던 파일, 넣을 수 없는 파일, gen/ 밖의 파일은 한 바이트도 바뀌지 않는다.
    for (const key of [MARKED, BROKEN, UNKNOWN, UPLOAD]) assert.deepEqual(await stored(key), original[key], `${key}가 바뀌었어요`);

    // 백업: 바꾼 파일의 원본과 기록만 남는다.
    const entries = await readBackup(backupDir);
    assert.deepEqual(entries.map((e) => e.key).sort(), Object.keys(TARGETS));
    for (const e of entries) {
      assert.deepEqual(new Uint8Array(await readFile(path.join(backupDir, "files", e.key))), original[e.key]);
      assert.equal(e.bytes, original[e.key].length);
    }
    // 로컬 저장소는 content-type을 기록하지 않아 파일 머리로 알아낸 형식을 쓴다.
    assert.deepEqual(
      Object.fromEntries(entries.map((e) => [e.key, e.contentType])),
      {
        "gen/userA/b1-0-aaaaaa.webp": "image/webp",
        "gen/userA/b1-1-bbbbbb.webp": "image/webp",
        "gen/userA/b2-0-cccccc.webp": "image/png",
        "gen/userB/b3-0-dddddd.webp": "image/jpeg",
        "gen/userB/b4-0-eeeeee.svg": "image/svg+xml",
      },
    );
  });

  test("다시 실행해도 안전하다: 넣을 대상이 0이고 파일이 그대로다", async () => {
    const before = await snapshot(root);
    const again = await mkdtemp(path.join(tmpdir(), "areun-backfill-again-"));
    try {
      const report = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(again) });
      assert.deepEqual([report.scanned, report.already, report.targets.length], [8, 6, 0]);
      assert.deepEqual(report.byFormat, {});
      assert.deepEqual(report.unmarkable.map((u) => u.key), [BROKEN, UNKNOWN]);
      assert.deepEqual(await snapshot(root), before);
      assert.deepEqual(await readdir(again), []);
    } finally {
      await rm(again, { recursive: true, force: true });
    }
  });

  test("되돌리기: 미리보기는 쓰지 않고, 실행하면 백업한 원본으로 돌아간다", async () => {
    const marked = await snapshot(root);
    const preview = await restoreAiImageBackfill(store, backupDir);
    assert.equal(preview.applied, false);
    assert.deepEqual(preview.restored, Object.keys(TARGETS));
    assert.deepEqual(await snapshot(root), marked);

    const report = await restoreAiImageBackfill(store, backupDir, { apply: true });
    assert.deepEqual(report.restored, Object.keys(TARGETS));
    assert.deepEqual([report.unchanged, report.skipped, report.errors], [[], [], []]);
    for (const key of Object.keys(original)) assert.deepEqual(await stored(key), original[key], `${key}가 원본과 달라요`);

    // 한 번 더 돌리면 이미 원본이라 아무것도 하지 않는다.
    const twice = await restoreAiImageBackfill(store, backupDir, { apply: true });
    assert.deepEqual([twice.restored, twice.unchanged], [[], Object.keys(TARGETS)]);
  });

  test("되돌리기는 그사이 지워진 파일을 다시 만들지 않고, 보정 뒤 바뀐 파일은 덮어쓰지 않는다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "areun-backfill-skip-"));
    try {
      await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(dir) });
      const [gone, changed, kept] = Object.keys(TARGETS);
      await rm(path.join(root, gone));
      const other = await bytesOf(sampleImage(10, 10).webp());
      await writeFile(path.join(root, changed), other);

      const report = await restoreAiImageBackfill(store, dir, { apply: true });
      assert.deepEqual(report.skipped.map((s) => s.key), [gone, changed]);
      assert.match(report.skipped[0].reason, /지금은 없는 파일/);
      assert.match(report.skipped[1].reason, /내용이 바뀐 파일/);
      assert.ok(report.restored.includes(kept));
      assert.equal(await store.get(gone), null);
      assert.deepEqual(await stored(changed), other);
      assert.deepEqual(await stored(kept), original[kept]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("저장된 AI 이미지 보정: 저장소가 알려 주는 content-type과 오류", () => {
  /** 메모리 저장소: 올린 요청을 모은다 */
  function memoryStore(files: Record<string, { bytes: Uint8Array; contentType: string | null }>) {
    const puts: { key: string; contentType: string }[] = [];
    const store: BackfillStore = {
      list: async (folder) => Object.keys(files).filter((k) => k.startsWith(folder) && !k.slice(folder.length).includes("/")),
      folders: async (folder) => [...new Set(Object.keys(files).filter((k) => k.startsWith(folder) && k.slice(folder.length).includes("/")).map((k) => `${folder}${k.slice(folder.length).split("/")[0]}/`))],
      get: async (key) => files[key] ?? null,
      put: async (key, bytes, contentType) => {
        puts.push({ key, contentType });
        files[key] = { bytes, contentType };
      },
    };
    return { store, puts };
  }

  test("저장소에 적힌 content-type 그대로 다시 올린다 (형식이 달라도 바꾸지 않는다)", async () => {
    const png = await bytesOf(sampleImage(20, 20).png());
    const { store, puts } = memoryStore({
      // Venice가 PNG를 줬지만 저장소에는 image/webp로 올라가 있던 파일
      "gen/u1/a.webp": { bytes: png, contentType: "image/webp" },
      "gen/u1/b.webp": { bytes: await bytesOf(sampleImage(20, 20).webp()), contentType: null },
    });
    const report = await backfillAiImageMetadata(store, "gen/", { apply: true });
    assert.equal(report.targets.length, 2);
    assert.deepEqual(puts.sort((a, b) => a.key.localeCompare(b.key)), [
      { key: "gen/u1/a.webp", contentType: "image/webp" },
      { key: "gen/u1/b.webp", contentType: "image/webp" },
    ]);
  });

  test("쓰기에 실패한 파일은 오류로 남고 원본은 백업에 있으며, 다시 돌리면 그 파일만 처리한다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "areun-backfill-fail-"));
    try {
      const a = await bytesOf(sampleImage(20, 20).webp());
      const b = await bytesOf(sampleImage(24, 24).webp());
      const { store } = memoryStore({ "gen/u1/a.webp": { bytes: a, contentType: "image/webp" }, "gen/u1/b.webp": { bytes: b, contentType: "image/webp" } });
      const put = store.put;
      store.put = async (key, bytes, contentType) => {
        if (key.endsWith("b.webp")) throw new Error("파일을 저장하지 못했어요");
        return put(key, bytes, contentType);
      };
      const report = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(dir) });
      assert.deepEqual(report.targets.map((t) => t.key), ["gen/u1/a.webp"]);
      assert.deepEqual(report.errors, [{ key: "gen/u1/b.webp", reason: "파일을 저장하지 못했어요" }]);
      assert.deepEqual((await store.get("gen/u1/b.webp"))?.bytes, b);
      assert.deepEqual(new Uint8Array(await readFile(path.join(dir, "files", "gen/u1/b.webp"))), b);

      store.put = put;
      const retry = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(dir) });
      assert.deepEqual([retry.already, retry.targets.map((t) => t.key), retry.errors], [1, ["gen/u1/b.webp"], []]);
      // 같은 백업 폴더에 다시 남겨도 처음 원본이 그대로다.
      assert.deepEqual(new Uint8Array(await readFile(path.join(dir, "files", "gen/u1/b.webp"))), b);
      assert.deepEqual((await readBackup(dir)).map((e) => e.key).sort(), ["gen/u1/a.webp", "gen/u1/b.webp"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("백업 폴더에 덜 쓰인 원본이 남아 있으면 그 백업을 믿지 않고 저장소 파일도 바꾸지 않는다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "areun-backfill-partial-"));
    const fresh = await mkdtemp(path.join(tmpdir(), "areun-backfill-fresh-"));
    try {
      const a = await bytesOf(sampleImage(20, 20).webp());
      const { store, puts } = memoryStore({ "gen/u1/a.webp": { bytes: a, contentType: "image/webp" } });
      // 앞선 실행이 원본을 쓰다 멈춰 앞부분만 남은 백업 파일
      await mkdir(path.join(dir, "files", "gen/u1"), { recursive: true });
      await writeFile(path.join(dir, "files", "gen/u1/a.webp"), a.slice(0, 10));

      const report = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(dir) });
      assert.deepEqual(report.targets, []);
      assert.deepEqual(report.errors.map((e) => e.key), ["gen/u1/a.webp"]);
      assert.match(report.errors[0].reason, /다른 원본이 이미 있어요/);
      assert.equal(puts.length, 0);
      assert.deepEqual((await store.get("gen/u1/a.webp"))?.bytes, a);
      // 남아 있던 파일을 덮어쓰지도, 기록을 남기지도 않는다.
      assert.deepEqual(new Uint8Array(await readFile(path.join(dir, "files", "gen/u1/a.webp"))), a.slice(0, 10));
      await assert.rejects(readBackup(dir), /ENOENT/);

      // 다른 백업 폴더를 주면 온전한 원본을 남기고 넣는다.
      const retry = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(fresh) });
      assert.deepEqual([retry.targets.map((t) => t.key), retry.errors], [["gen/u1/a.webp"], []]);
      assert.deepEqual(new Uint8Array(await readFile(path.join(fresh, "files", "gen/u1/a.webp"))), a);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(fresh, { recursive: true, force: true });
    }
  });

  test("쓰다 멈춘 임시 파일과 기록 줄이 남아 있어도 다시 돌릴 수 있고, 그 백업으로 되돌릴 수 있다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "areun-backfill-interrupted-"));
    try {
      const a = await bytesOf(sampleImage(20, 20).webp());
      const b = await bytesOf(sampleImage(24, 24).webp());
      const { store } = memoryStore({ "gen/u1/a.webp": { bytes: a, contentType: "image/webp" }, "gen/u1/b.webp": { bytes: b, contentType: "image/webp" } });
      // 앞선 실행이 a의 원본을 임시 파일에 쓰다가, 기록 한 줄을 쓰다가 멈춘 상태 (저장소 파일은 아직 바뀌지 않았다)
      await mkdir(path.join(dir, "files", "gen/u1"), { recursive: true });
      await writeFile(path.join(dir, "files", "gen/u1/a.webp.4242-0.partial"), a.slice(0, 10));
      await writeFile(path.join(dir, "manifest.jsonl"), '{"key":"gen/u1/a.webp","contentType":"image/we');

      const report = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(dir) });
      assert.deepEqual([report.targets.map((t) => t.key), report.errors], [["gen/u1/a.webp", "gen/u1/b.webp"], []]);
      // 원본 자리에는 온전한 파일만 있고, 끊긴 줄은 다음 줄과 붙지 않는다.
      assert.deepEqual(new Uint8Array(await readFile(path.join(dir, "files", "gen/u1/a.webp"))), a);
      assert.deepEqual(new Uint8Array(await readFile(path.join(dir, "files", "gen/u1/b.webp"))), b);
      const entries = await readBackup(dir);
      assert.deepEqual(entries.map((e) => [e.key, e.bytes]).sort(), [["gen/u1/a.webp", a.length], ["gen/u1/b.webp", b.length]]);

      const restored = await restoreAiImageBackfill(store, dir, { apply: true });
      assert.deepEqual([restored.restored, restored.skipped, restored.errors], [["gen/u1/a.webp", "gen/u1/b.webp"], [], []]);
      assert.deepEqual((await store.get("gen/u1/a.webp"))?.bytes, a);
      assert.deepEqual((await store.get("gen/u1/b.webp"))?.bytes, b);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("원본을 백업하지 못하면 저장소 파일을 바꾸지 않는다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "areun-backfill-nobackup-"));
    try {
      const a = await bytesOf(sampleImage(20, 20).webp());
      const { store, puts } = memoryStore({ "gen/u1/a.webp": { bytes: a, contentType: "image/webp" } });
      // 백업 파일을 둘 자리(files)가 폴더가 아니라 파일이라 원본을 쓸 수 없다.
      await writeFile(path.join(dir, "files"), "");
      const report = await backfillAiImageMetadata(store, "gen/", { apply: true, backup: backupTo(dir) });
      assert.deepEqual([report.targets, report.errors.map((e) => e.key), puts.length], [[], ["gen/u1/a.webp"], 0]);
      assert.deepEqual((await store.get("gen/u1/a.webp"))?.bytes, a);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("목록을 읽은 뒤 지워진 파일은 세기만 하고 다시 만들지 않는다", async () => {
    const { store, puts } = memoryStore({ "gen/u1/a.webp": { bytes: await bytesOf(sampleImage(20, 20).webp()), contentType: "image/webp" } });
    store.get = async () => null;
    const report = await backfillAiImageMetadata(store, "gen/", { apply: true });
    assert.deepEqual([report.scanned, report.gone, report.targets.length, puts.length], [1, 1, 0, 0]);
  });
});

describe("저장된 AI 이미지 보정: 로컬 폴더 (시드·견본 이미지)", () => {
  let root = "";
  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "areun-backfill-dir-"));
  });
  after(() => rm(root, { recursive: true, force: true }));

  test("하위 폴더까지 넣고 숨김 파일은 보지 않는다", async () => {
    const files: Record<string, Uint8Array> = {
      "characters/kyle/cover.webp": await bytesOf(sampleImage(60, 80).webp({ quality: 84 })),
      "characters/kyle/smile.webp": await bytesOf(sampleImage(60, 80).webp({ quality: 84 })),
      "banners/main.webp": await bytesOf(sampleImage(160, 68).webp({ quality: 84 })),
      ".DS_Store": new Uint8Array([0, 1, 2]),
    };
    for (const [key, bytes] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, key)), { recursive: true });
      await writeFile(path.join(root, key), bytes);
    }
    const store = directoryStore(root);
    const images = Object.keys(files).filter((k) => !k.startsWith(".")).sort();
    assert.deepEqual(await walkFiles(store, ""), images);

    const preview = await backfillAiImageMetadata(store, "");
    assert.deepEqual([preview.targets.length, preview.byFormat], [3, { webp: 3 }]);
    for (const key of images) assert.deepEqual(new Uint8Array(await readFile(path.join(root, key))), files[key]);

    const report = await backfillAiImageMetadata(store, "", { apply: true });
    assert.deepEqual(report.targets.map((t) => t.key), images);
    for (const key of images) {
      const now = new Uint8Array(await readFile(path.join(root, key)));
      assert.equal(hasAiImageMetadata(now), true);
      assert.equal(await samePixels(files[key], now), true);
    }
    assert.deepEqual(new Uint8Array(await readFile(path.join(root, ".DS_Store"))), files[".DS_Store"]);
    assert.equal((await backfillAiImageMetadata(store, "", { apply: true })).targets.length, 0);
  });

  test("폴더 밖을 가리키는 키는 읽지 않는다", async () => {
    await assert.rejects(directoryStore(root).get("../outside.webp"), /폴더 밖 경로/);
  });
});

describe("samePixels", () => {
  test("메타데이터만 다르면 같고, 그림이 다르거나 풀 수 없으면 다르다", async () => {
    const a = await bytesOf(sampleImage(32, 32).webp({ quality: 80 }));
    assert.equal(await samePixels(a, embedAiImageMetadata(a)!), true);
    assert.equal(await samePixels(a, await bytesOf(sampleImage(32, 32).webp({ quality: 30 }))), false);
    assert.equal(await samePixels(a, await bytesOf(sampleImage(32, 31).webp({ quality: 80 }))), false);
    assert.equal(await samePixels(a, a.slice(0, 100)), false);
  });
});

describe("저장소 읽기 (get·folders)", () => {
  test("로컬: 없는 파일은 null, 없는 폴더는 빈 목록", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "areun-storage-"));
    const previous = process.env.STORAGE_LOCAL_DIR;
    process.env.STORAGE_LOCAL_DIR = dir;
    try {
      const store = createStorage("local");
      await store.put("gen/u1/a.webp", new Uint8Array([1, 2, 3]), "image/webp");
      assert.deepEqual(await store.get("gen/u1/a.webp"), { bytes: new Uint8Array([1, 2, 3]), contentType: null });
      assert.equal(await store.get("gen/u1/none.webp"), null);
      assert.deepEqual(await store.folders("gen/"), ["gen/u1/"]);
      assert.deepEqual(await store.folders("tts/"), []);
      await assert.rejects(store.get("../etc/passwd"), /잘못된 파일 경로/);
    } finally {
      process.env.STORAGE_LOCAL_DIR = previous;
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("Supabase: 목록의 하위 폴더(id null)와 인증 주소 내려받기", async () => {
    process.env.SUPABASE_URL = "https://test.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
    process.env.SUPABASE_STORAGE_BUCKET = "uploads";
    const API = "https://test.supabase.co/storage/v1";
    const users = Array.from({ length: 130 }, (_, i) => `u${String(i).padStart(3, "0")}`);
    const objects: Record<string, Uint8Array> = { "gen/u000/a.webp": new Uint8Array([9, 8, 7]) };
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const target = String(input);
      const method = init?.method ?? "GET";
      calls.push(`${method} ${target}`);
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer service-key");
      if (method === "POST" && target === `${API}/object/list/uploads`) {
        const body = JSON.parse(String(init?.body)) as { prefix: string; limit: number; offset: number };
        // 목록 API처럼 접두어를 폴더로 읽어 바로 아래 항목만 돌려준다(하위 폴더는 id null).
        const items =
          body.prefix === "gen"
            ? [...users.map((name) => ({ name, id: null })), { name: "stray.webp", id: "file-1" }]
            : body.prefix === "gen/u000"
              ? [{ name: "a.webp", id: "file-2" }]
              : [];
        return Response.json(items.slice(body.offset, body.offset + body.limit));
      }
      if (method === "GET" && target.startsWith(`${API}/object/uploads/`)) {
        const key = target.slice(`${API}/object/uploads/`.length);
        if (key === "gen/u000/old.webp") return Response.json({ statusCode: "404", error: "not_found", message: "Object not found" }, { status: 400 });
        if (key === "gen/u000/down.webp") return new Response("upstream", { status: 500 });
        const bytes = objects[key];
        return bytes ? new Response(Buffer.from(bytes), { headers: { "content-type": "image/webp" } }) : new Response("{}", { status: 404 });
      }
      throw new Error(`예상하지 못한 요청: ${method} ${target}`);
    }) as typeof fetch;
    const silenced = mock.method(console, "error", () => {});
    try {
      const store = createStorage("supabase");
      // 한 번에 100개씩 받으므로 사용자 폴더 130개는 두 번에 나눠 온다.
      assert.deepEqual(await store.folders("gen/"), users.map((u) => `gen/${u}/`));
      assert.deepEqual(await store.list("gen/"), ["gen/stray.webp"]);
      assert.deepEqual(await store.list("gen/u000/"), ["gen/u000/a.webp"]);
      assert.deepEqual(await store.get("gen/u000/a.webp"), { bytes: new Uint8Array([9, 8, 7]), contentType: "image/webp" });
      assert.equal(await store.get("gen/u000/none.webp"), null);
      assert.equal(await store.get("gen/u000/old.webp"), null);
      await assert.rejects(store.get("gen/u000/down.webp"), /파일을 읽지 못했어요/);
      // 내려받기는 공개 주소(…/object/public/…)가 아니라 인증 주소를 쓴다.
      assert.ok(calls.includes(`GET ${API}/object/uploads/gen/u000/a.webp`));
      assert.ok(!calls.some((c) => c.includes("/object/public/")));
    } finally {
      globalThis.fetch = realFetch;
      silenced.mock.restore();
    }
  });

  test("S3: 공통 접두어를 하위 폴더로 읽고, 없는 키는 null", async () => {
    process.env.S3_BUCKET = "bucket";
    const send = mock.method(S3Client.prototype, "send", async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      const { input } = command;
      if (command.constructor.name === "ListObjectsV2Command") {
        assert.deepEqual([input.Bucket, input.Prefix, input.Delimiter], ["bucket", "gen/", "/"]);
        return input.ContinuationToken
          ? { Contents: [{ Key: "gen/stray.webp" }], CommonPrefixes: [{ Prefix: "gen/u2/" }], IsTruncated: false }
          : { CommonPrefixes: [{ Prefix: "gen/u1/" }], IsTruncated: true, NextContinuationToken: "next" };
      }
      if (command.constructor.name === "GetObjectCommand") {
        if (input.Key !== "gen/u1/a.webp") throw Object.assign(new Error("The specified key does not exist."), { name: "NoSuchKey" });
        return { Body: { transformToByteArray: async () => new Uint8Array([4, 5, 6]) }, ContentType: "image/webp" };
      }
      throw new Error(`예상하지 못한 명령: ${command.constructor.name}`);
    });
    try {
      const store = createStorage("s3");
      assert.deepEqual(await store.folders("gen/"), ["gen/u1/", "gen/u2/"]);
      assert.deepEqual(await store.list("gen/"), ["gen/stray.webp"]);
      assert.deepEqual(await store.get("gen/u1/a.webp"), { bytes: new Uint8Array([4, 5, 6]), contentType: "image/webp" });
      assert.equal(await store.get("gen/u1/none.webp"), null);
    } finally {
      send.mock.restore();
    }
  });
});
