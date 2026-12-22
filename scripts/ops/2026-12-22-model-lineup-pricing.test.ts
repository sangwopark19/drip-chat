import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "@/db";
import { workVersions } from "@/db/mobile-access";
import { aiModels, banners, characterDrafts, characters, chatRooms, notices, user } from "@/db/schema";
import { lockApprovedSource, reviewWork, submitWork } from "@/lib/access/works";
import { MODELS } from "../seed-data";

// 명시적으로 실행하는 리허설: pnpm tsx --conditions=react-server --test scripts/ops/2026-12-22-model-lineup-pricing.test.ts
// 빈 임시 PGlite만 쓴다. 기존 DB에는 연결하지 않는다.
const FORWARD = readFileSync("scripts/ops/2026-12-22-model-lineup-pricing.sql", "utf8");
const ROLLBACK = readFileSync("scripts/ops/2026-12-22-model-lineup-pricing-rollback.sql", "utf8");
const NOTICE = readFileSync("scripts/ops/2026-12-22-price-cut-notice.sql", "utf8");
const SOL = "openai-gpt-6-sol";
const TERRA = "openai-gpt-61-terra";
const HYDROGEN = "gemini-4-hydrogen";
const HELIUM = "gemini-helium";
/** 실행 전 운영 값 */
const BEFORE: [string, number][] = [
  ["openai-gpt-6-luna", 10], [TERRA, 35], ["gemini-3-8-flash", 60], [SOL, 70], ["claude-sonnet-5-5", 120], [HYDROGEN, 150],
  ["gemini-4-carbon", 240], ["claude-opus-5-5", 240],
];

const client = new PGlite();
const local = drizzle(client);
const db = local as unknown as Database;

const scenario = (id: string) => ({
  id, title: "기차역 \"3번\"", situation: "비가 온다\n우산이 없다\t\\", firstMessage: "안녕 👋 / <b>", date: "", location: "", playGuide: "", replySuggestions: ["응"],
});
const config = (...models: string[]) => ({
  mode: "individual" as const, outputLevel: 1.25 as const, thinkingLevel: "low" as const,
  models: models.map((model, i) => ({ model, outputLevel: ([0.75, 1.5, 2] as const)[i % 3], thinkingLevel: "low" as const })),
});
type Settings = NonNullable<typeof characters.$inferInsert.chatSettings>;

async function work(name: string, recommendedModel: string, settings?: Settings) {
  const [row] = await db.insert(characters).values({
    creatorId: "maker", status: "published", reviewStatus: "approved", name, recommendedModel, scenarios: [scenario("s1")],
    systemPrompt: "제어 문자 \u0001 · 줄\r\n바꿈 · 한글", ...(settings ? { chatSettings: settings } : {}),
  }).returning();
  return row.id;
}
async function room(characterId: string, modelId: string | null) {
  const [row] = await db.insert(chatRooms).values({ characterId, userId: "reader", modelId }).returning();
  return row.id;
}
const revision = async (id: string) =>
  (await client.query<{ r: string }>(
    `select encode(sha256(convert_to((to_jsonb(characters) - array['updated_at','like_count','comment_count','chat_count','review_status',
     'review_note','boost_until'])::text,'UTF8')),'hex') r from characters where id = $1`, [id])).rows[0].r;

const dump = async () => ({
  models: await db.select({ id: aiModels.id, cost: aiModels.cost, enabled: aiModels.enabled, badge: aiModels.badge, list: aiModels.listCost, order: aiModels.sortOrder })
    .from(aiModels).orderBy(aiModels.id),
  rooms: await db.select().from(chatRooms).orderBy(chatRooms.id),
  characters: await db.select().from(characters).orderBy(characters.id),
  versions: await db.select().from(workVersions).orderBy(workVersions.id),
  drafts: await db.select().from(characterDrafts).orderBy(characterDrafts.id),
});

const ids: Record<string, string> = {};
before(async () => {
  await migrate(local, { migrationsFolder: "./drizzle" });
  await db.insert(user).values(["maker", "reader"].map((id) => ({ id, name: id, email: `${id}@example.invalid` })));
  await db.insert(aiModels).values([
    ...BEFORE.map(([id, cost], i) => ({ id, name: id, cost, enabled: true, isDefault: id === "gemini-3-8-flash", badge: id.startsWith("gemini-4") ? "new" : "", sortOrder: i })),
    { id: "deepseek-v4-flash", name: "보조", cost: 0, enabled: false, sortOrder: 20 },
  ]);
  ids.sol = await work("솔", SOL, { modelConfig: config("gemini-3-8-flash", SOL), prioritizeUserKeywords: true });
  ids.hydrogen = await work("하이드로젠", HYDROGEN);
  ids.both = await work("둘 다", "gemini-3-8-flash", { modelConfig: config(TERRA, SOL, HYDROGEN) });
  ids.flash = await work("플래시", "gemini-3-8-flash", { modelConfig: config("gemini-3-8-flash") });
  for (const key of ["sol", "both", "flash"]) {
    const version = await submitWork(db, "maker", ids[key]);
    assert.ok(await reviewWork(db, version.id, "approved"));
    ids[`${key}Version`] = version.id;
  }
  ids.hydrogenVersion = (await submitWork(db, "maker", ids.hydrogen)).id; // 심사 대기
  ids.solRoom = await room(ids.sol, SOL);
  ids.hydrogenRoom = await room(ids.hydrogen, HYDROGEN);
  ids.flashRoom = await room(ids.flash, "gemini-3-8-flash");
  ids.emptyRoom = await room(ids.flash, null);
  const [draft] = await db.insert(characterDrafts).values({
    userId: "maker", characterId: ids.sol, name: "솔",
    data: { name: "솔", recommendedModel: SOL, chatSettings: { modelConfig: config(SOL) },
      _mobile: { rev: 1, versionAt: "x", source: await revision(ids.sol), data: { recommendedModel: SOL } } },
  }).returning();
  ids.draft = draft.id;
});
after(() => client.close());

const approvedDigestMatches = async (key: string) => {
  const [v] = await db.select({ digest: workVersions.digest }).from(workVersions).where(eq(workVersions.id, ids[`${key}Version`]));
  return lockApprovedSource(db, ids[key], "maker", v.digest);
};

test("예상과 다른 가격이면 아무것도 바꾸지 않고 멈춘다", async () => {
  const was = await dump();
  await db.update(aiModels).set({ cost: 65 }).where(eq(aiModels.id, "gemini-3-8-flash"));
  await assert.rejects(client.exec(FORWARD), /gemini-3-8-flash=65/);
  await client.exec("ROLLBACK");
  await db.update(aiModels).set({ cost: 60 }).where(eq(aiModels.id, "gemini-3-8-flash"));
  await assert.rejects(client.exec(ROLLBACK), /되돌릴 값이 없어/);
  await client.exec("ROLLBACK");
  assert.deepEqual(await dump(), was);
});

test("가격·모델·방·작품·승인본·초안을 옮기고, 두 번 실행해도 같고, 되돌리면 실행 전과 같다", async () => {
  const was = await dump();
  for (const key of ["sol", "both", "flash"]) assert.ok(await approvedDigestMatches(key), key);

  await client.exec(FORWARD);
  const now = await dump();

  // 켜진 모델과 가격이 시드와 같다
  const enabled = await db.select().from(aiModels).where(eq(aiModels.enabled, true)).orderBy(aiModels.sortOrder);
  const cut = new Map(BEFORE.filter(([id, cost]) => cost > (MODELS.find((m) => m.id === id)?.cost ?? cost)));
  const seed = MODELS.filter((m) => m.enabled !== false).map((m) => [m.id, m.cost, cut.has(m.id) ? "sale" : (m.badge ?? "")]);
  assert.deepEqual(enabled.map((m) => [m.id, m.cost, m.badge]).sort(), seed.sort());
  assert.deepEqual(enabled.map((m) => m.cost), [10, 35, 50, 70, 100, 200, 200]);
  // 내린 네 모델만 이전 가격을 줄 그어 보여 준다
  assert.deepEqual(enabled.filter((m) => m.listCost !== null).map((m) => [m.listCost, m.cost]), [[60, 50], [120, 100], [240, 200], [240, 200]]);
  assert.equal(enabled.find((m) => m.id === HELIUM)?.maxOutputTokens, 65536);

  // 방: 끄는 모델만 옮기고, 어느 방도 답변당 가격이 오르지 않는다
  const oldCost = new Map(BEFORE);
  const newCost = new Map(now.models.map((m) => [m.id, m.cost]));
  const model = Object.fromEntries(now.rooms.map((r) => [r.id, r.modelId]));
  assert.deepEqual([ids.solRoom, ids.hydrogenRoom, ids.flashRoom, ids.emptyRoom].map((id) => model[id]), [TERRA, HELIUM, "gemini-3-8-flash", null]);
  for (const r of was.rooms) if (r.modelId) assert.ok(newCost.get(model[r.id]!)! <= oldCost.get(r.modelId)!, r.modelId);

  const c = Object.fromEntries(now.characters.map((row) => [row.id, row]));
  assert.equal(c[ids.sol].recommendedModel, TERRA);
  assert.deepEqual(c[ids.sol].chatSettings?.modelConfig, config("gemini-3-8-flash", TERRA));
  assert.equal(c[ids.hydrogen].recommendedModel, HELIUM);
  // Terra 항목이 이미 있으면 Sol 항목은 뺀다
  assert.deepEqual(c[ids.both].chatSettings?.modelConfig?.models.map((m) => [m.model, m.outputLevel]), [[TERRA, 0.75], [HELIUM, 2]]);
  assert.doesNotMatch(JSON.stringify([now.rooms, now.characters, now.versions, now.drafts]), /gpt-6-sol|hydrogen/);
  // updated_at과 그 밖의 값은 그대로
  const rest = (d: typeof was) => d.characters.map((row) => ({ ...row, recommendedModel: null, chatSettings: null }));
  assert.deepEqual(rest(now), rest(was));
  assert.deepEqual(now.rooms.map((r) => r.updatedAt), was.rooms.map((r) => r.updatedAt));

  // 승인본과 원본이 여전히 맞고, 심사 대기 판을 승인할 수 있다
  for (const key of ["sol", "both", "flash"]) assert.ok(await approvedDigestMatches(key), key);
  assert.ok(await approvedDigestMatches("hydrogen"));
  const [draft] = now.drafts;
  assert.equal((draft.data._mobile as { source: string }).source, await revision(ids.sol));

  await client.exec(FORWARD);
  assert.deepEqual(await dump(), now);

  await client.exec(ROLLBACK);
  const back = await dump();
  assert.deepEqual({ ...back, models: back.models.filter((m) => m.id !== HELIUM) }, was);
  assert.equal(back.models.find((m) => m.id === HELIUM)?.enabled, false);
  await client.exec(ROLLBACK);
  assert.deepEqual(await dump(), back);
});

test("되돌릴 때 그 뒤에 사람이 바꾼 값은 지킨다", async () => {
  await client.exec(FORWARD);
  assert.ok(await reviewWork(db, ids.hydrogenVersion, "approved"));
  await db.update(chatRooms).set({ modelId: "gemini-4-carbon" }).where(eq(chatRooms.id, ids.solRoom));
  await db.update(characters).set({ recommendedModel: "claude-opus-5-5" }).where(eq(characters.id, ids.sol));
  await client.exec(ROLLBACK);
  const [r] = await db.select().from(chatRooms).where(eq(chatRooms.id, ids.solRoom));
  assert.equal(r.modelId, "gemini-4-carbon");
  const [c] = await db.select().from(characters).where(eq(characters.id, ids.sol));
  assert.equal(c.recommendedModel, "claude-opus-5-5");
  assert.ok(await approvedDigestMatches("hydrogen"));
  const [left] = await db.select({ n: sql<number>`count(*)::int` }).from(chatRooms).where(eq(chatRooms.modelId, HELIUM));
  assert.equal(left.n, 0);
});

test("공지와 배너는 한 번만 들어가고, 적힌 가격이 실제 바뀐 가격과 같다", async () => {
  await client.exec(NOTICE);
  await client.exec(NOTICE);
  const [notice, ...moreNotices] = await db.select().from(notices);
  const [banner, ...moreBanners] = await db.select().from(banners);
  assert.deepEqual([moreNotices.length, moreBanners.length], [0, 0]);
  assert.ok(notice.pinned && notice.published && banner.active);
  assert.equal(banner.href, `/notices/${notice.id}`);
  assert.ok(existsSync(`public${banner.imageUrl}`));
  for (const [id, before] of BEFORE) {
    const model = MODELS.find((m) => m.id === id)!;
    if (model.cost < before) {
      assert.ok(notice.body.includes(`· ${model.name}: ${before} → ${model.cost}크라운`), id);
      assert.equal(before / model.cost, 1.2, "20% 더");
    }
  }
  const helium = MODELS.find((m) => m.id === HELIUM)!;
  assert.ok(notice.body.includes(`${helium.name}(${helium.cost}크라운)`));
});
