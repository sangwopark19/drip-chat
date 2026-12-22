import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { banners, devNotes, notices } from "@/db/schema";
import { blockedInfo, riskyWords } from "@/lib/dev-notes/shared";
import { lengthPrice } from "@/lib/model-output";
import { MODELS } from "../seed-data";

// 명시적으로 실행하는 리허설: pnpm tsx --conditions=react-server --test scripts/ops/2026-12-22-flat-price-notice.test.ts
// 빈 임시 PGlite만 쓴다. 기존 DB에는 연결하지 않는다.
const NOTICE = readFileSync("scripts/ops/2026-12-22-flat-price-notice.sql", "utf8");
const BANNER = readFileSync("scripts/ops/2026-12-22-flat-price-banner.sql", "utf8");
const client = new PGlite();
const db = drizzle(client);

before(async () => {
  await migrate(db, { migrationsFolder: "./drizzle" });
  for (const sql of [NOTICE, NOTICE, BANNER, BANNER]) await client.exec(sql);
});

test("두 번 실행해도 공지·배너·개발자 노트가 하나씩이고 서로 이어진다", async () => {
  const [notice, ...moreNotices] = await db.select().from(notices);
  const [banner, ...moreBanners] = await db.select().from(banners);
  const [note, ...moreNotes] = await db.select().from(devNotes);
  assert.deepEqual([moreNotices.length, moreBanners.length, moreNotes.length], [0, 0, 0]);
  assert.ok(notice.pinned && notice.published && banner.active && note.published);
  assert.equal(banner.href, `/notices/${notice.id}`);
  assert.ok(existsSync(`public${banner.imageUrl}`));
  assert.equal(note.discordPostedAt, null);
  const text = [note.title, note.summary, ...note.items.map((i) => i.text)].join("\n");
  assert.deepEqual([blockedInfo(text), riskyWords(text)], [[], []]);
});

test("공지에 적은 1회 값이 화면·차감과 같은 계산에서 나온다", async () => {
  const [notice] = await db.select().from(notices);
  const onSale = MODELS.filter((m) => m.enabled !== false && m.cost > 0);
  assert.equal(onSale.length, 7);
  for (const model of onSale) {
    const prices = [1, 2, 4].map((x) => model.cost + lengthPrice(model, x)).join(" / ");
    assert.ok(notice.body.includes(`· ${model.name}: ${prices}크라운`), `${model.name}: ${prices}`);
  }
});

test("월 구독이나 길이와 관계없는 가격으로 읽힐 말을 쓰지 않는다", async () => {
  const [notice] = await db.select().from(notices);
  assert.match(notice.body, /월 구독이 아니에요/);
  assert.doesNotMatch(notice.title + notice.body, /정액제|무제한|길이와 상관없이 같은/);
  const sentence = "답변이 모델별 기본 분량보다 길면 넘은 분량만큼 답변이 끝난 뒤 더 차감될 수 있어요.";
  assert.ok(notice.body.includes(sentence));
  assert.ok(readFileSync("src/components/legal/policies/previous/terms-2026-12-07.ts", "utf8").includes(sentence));
});
