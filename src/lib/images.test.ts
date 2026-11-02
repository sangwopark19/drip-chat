import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { imageModels } from "@/db/schema";
import { priceUsd } from "@/lib/ai/venice-pricing";
import { drawAspect, imageTierPrices, isProImageModel, PRO_IMAGE, resolveTierModel } from "@/lib/images";
import { imageStyleLabel, normalizeImageStyle } from "@/lib/image-styles";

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
