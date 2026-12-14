import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { closeDb, db, getDb } from "@/db";
import { aiUsage, imageModels, user } from "@/db/schema";
import { hasAiImageMetadata } from "@/lib/ai-image-metadata";
import { priceUsd } from "@/lib/ai/venice-pricing";
import { drawAspect, generateImages, imageTierPrices, isProImageModel, PRO_IMAGE, resolveTierModel } from "@/lib/images";
import { imageStyleLabel, normalizeImageStyle } from "@/lib/image-styles";
import { grantPoints } from "@/lib/points";
import { readLocalFile } from "@/lib/storage";

/*
 * AI 이미지 화면의 프로·일반 생성 규칙 (2026-11 투킷식): 메모리 PGlite에 실제 마이그레이션을 적용해 확인한다.
 * 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(imageModels).values([
    { id: "nano", name: "비싼 기본", cost: 310, isDefault: true, sortOrder: 0 },
    { id: "z-image", name: "싼 모델", cost: 35, sortOrder: 2 },
    { id: "wai", name: "같은 가격 앞 순서", cost: 35, sortOrder: 1 },
    { id: "off", name: "꺼진 더 싼 모델", cost: 5, enabled: false, sortOrder: 3 },
    { id: "lustify", name: "성인", cost: 20, allowsAdult: true, sortOrder: 4 },
  ]);
});
after(() => closeDb());

describe("생성 방식별 모델과 가격", () => {
  test("프로는 관리자 기본 모델과 상관없이 GPT Image 2.5 medium으로 장당 130드립이다", async () => {
    const pro = await resolveTierModel("pro");
    assert.equal(pro?.model.id, "gpt-image-2-5-flare");
    assert.equal(pro?.cost, 130);
    assert.equal(pro?.quality, "medium");
  });

  test("일반은 켜진 일반 모델 중 가장 싼 모델(같으면 앞 순서)의 가격이다", async () => {
    const normal = await resolveTierModel("normal");
    assert.equal(normal?.model.id, "wai");
    assert.equal(normal?.cost, 35);
    assert.deepEqual(await imageTierPrices(), { pro: 130, normal: 35 });
  });

  test("성인 이미지는 성인 전용 모델로 그리되 프로 가격은 그대로다", async () => {
    assert.deepEqual([(await resolveTierModel("pro", true))?.model.id, (await resolveTierModel("pro", true))?.cost], ["lustify", 130]);
    assert.equal((await resolveTierModel("normal", true))?.cost, 20);
  });

  test("생성 기록의 PRO 배지는 프로 모델과 그 편집 모델로 그린 장에만 붙는다", () => {
    assert.ok(isProImageModel(PRO_IMAGE.model.id));
    assert.ok(isProImageModel(PRO_IMAGE.editModel));
    assert.ok(!isProImageModel("wai"));
  });
});

describe("비율", () => {
  const gpt = { sizing: "aspect", aspectRatios: [...PRO_IMAGE.model.aspectRatios] };

  test("GPT Image 2.5에 없는 4:3은 3:2로 그려 가운데를 자른다", () => {
    assert.deepEqual(drawAspect(gpt, "4:3"), { request: "3:2", crop: "4:3" });
    assert.deepEqual(drawAspect(gpt, "3:4"), { request: "3:4", crop: null });
    assert.equal(drawAspect(gpt, "5:4"), null);
  });

  test("픽셀 크기로 그리는 모델은 등록한 비율 목록과 상관없이 4:3을 그대로 그린다", () => {
    assert.deepEqual(drawAspect({ sizing: "pixel", aspectRatios: ["1:1"] }, "4:3"), { request: "4:3", crop: null });
  });
});

describe("스타일", () => {
  test("예전 스타일 ID는 지금 6종으로 이어지고, 대응이 없으면 이름만 남는다", () => {
    assert.equal(normalizeImageStyle("shoujo"), "pure");
    assert.equal(normalizeImageStyle("watercolor"), null);
    assert.equal(imageStyleLabel("romance-fantasy"), "로판");
    assert.equal(imageStyleLabel("watercolor"), "수채화");
  });
});

describe("품질별 원가", () => {
  const price = {
    type: "image",
    pricing: { resolutions: { "1K": { usd: 0.07 } }, quality: { "1K": { high: { usd: 0.07 }, medium: { usd: 0.04 } } } },
  };
  const one = { promptTokens: 0, cachedReadTokens: 0, cacheWriteTokens: 0, completionTokens: 0, units: 1 };

  test("보낸 품질의 가격으로 계산하고, 품질을 안 보내면 high로 계산한다", () => {
    assert.equal(priceUsd(price, one, "medium"), 0.04);
    assert.equal(priceUsd(price, one), 0.07);
  });
});

describe("AI 생성 표시 (저장하는 파일의 메타데이터)", () => {
  const model = { id: "z-image", name: "싼 모델", cost: 35, sizing: "aspect", aspectRatios: ["1:1", "3:2"], allowsAdult: false };
  let dir = "";

  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "areun-gen-"));
    process.env.STORAGE_LOCAL_DIR = dir;
  });
  after(() => rm(dir, { recursive: true, force: true }));

  async function paidUser() {
    const userId = `u_${nanoid(10)}`;
    await db.insert(user).values({ id: userId, name: "테스터", email: `${userId}@test.local` });
    await grantPoints(userId, 1000, "charge", "충전");
    return userId;
  }
  const stored = (url: string) => readLocalFile(url.replace(/^\/files\//, ""));

  /** Venice 이미지 생성 응답을 흉내 낸다. 보낸 요청 본문을 모아 돌려준다 */
  async function withVenice<T>(image: Uint8Array, run: () => Promise<T>) {
    const requests: Record<string, unknown>[] = [];
    const realFetch = globalThis.fetch;
    process.env.VENICE_API_KEY = "test-key";
    process.env.VENICE_BASE_URL = "https://venice.test/api/v1";
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://venice.test/api/v1/image/generate");
      requests.push(JSON.parse(String(init?.body)));
      return Response.json({ images: [Buffer.from(image).toString("base64")] });
    };
    try {
      return { result: await run(), requests };
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.VENICE_API_KEY;
      delete process.env.VENICE_BASE_URL;
    }
  }

  const webp = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: { r: 180, g: 90, b: 40 } } })
      .webp({ quality: 80 })
      .toBuffer();

  test("모의 이미지(SVG)를 저장할 때 AI 생성 메타데이터가 들어간다", async () => {
    const userId = await paidUser();
    const { images } = await generateImages({ userId, model, prompt: "moonlit rooftop", count: 2 });
    assert.equal(images.length, 2);
    for (const image of images) assert.equal(hasAiImageMetadata(await stored(image.url)), true);
  });

  test("Venice가 그린 WebP는 그림 위 워터마크 없이 받아, 그림은 그대로 두고 메타데이터만 넣어 저장한다", async () => {
    const userId = await paidUser();
    const source = await webp(256, 256);
    const { result, requests } = await withVenice(source, () => generateImages({ userId, model, prompt: "moonlit rooftop", aspectRatio: "1:1" }));
    assert.equal(requests[0].hide_watermark, true);
    const file = await stored(result.images[0].url);
    assert.equal(hasAiImageMetadata(file), true);
    assert.equal(hasAiImageMetadata(source), false);
    const [before, after] = await Promise.all([sharp(source).raw().toBuffer(), sharp(file).raw().toBuffer()]);
    assert.ok(before.equals(after), "저장한 그림이 받은 그림과 달라요");
    const [usage] = await db.select({ note: aiUsage.note, ok: aiUsage.ok }).from(aiUsage).where(eq(aiUsage.userId, userId));
    assert.deepEqual(usage, { note: "", ok: true });
  });

  test("비율을 맞추려고 자른 그림(4:3)에도 자른 뒤에 메타데이터가 들어간다", async () => {
    const userId = await paidUser();
    const { result, requests } = await withVenice(await webp(300, 200), () =>
      generateImages({ userId, model, prompt: "moonlit rooftop", aspectRatio: "4:3" }),
    );
    assert.equal(requests[0].aspect_ratio, "3:2");
    const file = await stored(result.images[0].url);
    const meta = await sharp(file).metadata();
    assert.deepEqual([meta.width, meta.height], [267, 200]);
    assert.ok(meta.xmpAsString?.includes("trainedAlgorithmicMedia"));
  });

  test("메타데이터를 넣을 수 없는 형식은 그대로 저장하고 원가 기록에 unmarked로 남긴다", async () => {
    const userId = await paidUser();
    const gif = new TextEncoder().encode("GIF89a-not-a-real-image");
    const realError = console.error;
    const errors: string[] = [];
    console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" "));
    try {
      const { result } = await withVenice(gif, () => generateImages({ userId, model, prompt: "moonlit rooftop", aspectRatio: "1:1" }));
      assert.deepEqual([...(await stored(result.images[0].url))], [...gif]);
    } finally {
      console.error = realError;
    }
    assert.ok(errors.some((line) => line.includes("AI 생성 메타데이터를 넣지 못했어요")));
    const [usage] = await db.select({ note: aiUsage.note }).from(aiUsage).where(eq(aiUsage.userId, userId));
    assert.equal(usage.note, "unmarked");
  });
});
