import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adminActions, appSettings, characters, characterTags, contentBlocks, homeSections, tags, user } from "@/db/schema";
import { HOME_PAGE_SIZE } from "@/lib/discover";
import type { CurrentUser } from "@/lib/session";

let covers: typeof import("@/lib/queries/public-covers");
let review: typeof import("./public-covers");
let actingUser: CurrentUser | null = null;
export async function getCurrentUser() { return actingUser; }
export async function connection() {}
const invalidated: string[] = [];
export function revalidatePath(path: string) { invalidated.push(path); }
let queries: typeof import("@/lib/queries/home-lineup");
let actions: typeof import("./admin-home-lineup");
let home: typeof import("@/lib/queries/home");
let picks: typeof import("@/lib/queries/home-picks");
const admin = { id: "admin", role: "admin" } as CurrentUser;
const reader = { id: "reader", role: "user" } as CurrentUser;
const [first, second, mature, removed] = Array.from({ length: 4 }, () => randomUUID());
const valid = { revision: null, opening: [second, first], later: [mature] };

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["next/server", "next/navigation", "next/cache", "@/lib/auth"].includes(id) ||
        (id === "@/lib/session" && context.parentURL?.endsWith("/admin-guard.ts"))) {
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      }
      return next(id, context);
    },
  });
  try {
    covers = await import("@/lib/queries/public-covers");
    review = await import("./public-covers");
    queries = await import("@/lib/queries/home-lineup");
    actions = await import("./admin-home-lineup");
    home = await import("@/lib/queries/home");
    picks = await import("@/lib/queries/home-picks");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(user).values(["admin", "reader", "maker"].map(id => ({ id, name: id, email: id + "@example.invalid" })));
  const base = { creatorId: "maker", status: "published", visibility: "public", reviewStatus: "approved", pairing: "none" };
  await db.insert(characters).values([
    { ...base, id: first, name: "첫 작품", pairing: "gl" },
    { ...base, id: second, name: "둘째" },
    { ...base, id: mature, name: "성인", isAdult: true, coverImage: "adult.webp" },
    { ...base, id: removed, name: "링크", visibility: "link" },
  ]);
  await db.insert(contentBlocks).values({ userId: reader.id, kind: "character", value: second });
});
after(closeDb);

test("기본 편성은 읽기만 하며 비회원·일반 회원과 부적합한 편성은 저장할 수 없다", async () => {
  const initial = (await queries.readHomeLineups()).home;
  assert.equal(initial.revision, null);
  assert.equal(initial.opening.length, HOME_PAGE_SIZE - 3);
  assert.equal(initial.later.length, 1);
  for (actingUser of [null, reader]) assert.equal((await actions.saveHomeLineup(valid)).ok, false);
  actingUser = admin;
  const catalog = await queries.lineupCatalog(admin);
  assert.equal(catalog.some(w => w.id === removed), false);
  assert.equal(catalog.find(w => w.id === mature)?.imageUrl, null);
  const tooMany = Array.from({ length: HOME_PAGE_SIZE + 1 }, () => randomUUID());
  for (const opening of [[first, first.toUpperCase()], [mature], [removed], [randomUUID()], ["bad"], tooMany]) {
    assert.equal((await actions.saveHomeLineup({ ...valid, opening })).ok, false);
  }
  assert.deepEqual(invalidated, []);
  assert.equal((await db.select().from(appSettings).where(eq(appSettings.key, queries.LINEUP_KEYS.home))).length, 0);
  assert.equal((await db.select().from(adminActions)).length, 0);
});

test("첫 저장과 수정의 충돌을 막고, 빈 편성도 유지하며, 조회 때 독자별 조건과 공개 상태를 다시 확인한다", async () => {
  actingUser = admin;
  const saved = await actions.saveHomeLineup(valid);
  assert.ok(saved.ok);
  assert.deepEqual(invalidated, ["/", "/admin/home-lineup"]);
  assert.equal((await actions.saveHomeLineup({ ...valid, opening: [] })).ok, false);
  const config = (await queries.readHomeLineups()).home;
  assert.deepEqual(config, saved.data);
  const visible = async (viewer: CurrentUser | null, pairing = "all") =>
    (await queries.homeLineup(viewer, pairing, config)).map(w => w.id);
  assert.deepEqual(await visible(null), [second, first]);
  assert.deepEqual(await visible(null, "hl"), [second]);
  assert.deepEqual(await visible(reader), [first]);
  assert.deepEqual(await visible({ ...reader, adultContentVisible: true, adultVerified: true, showAdult: true }), [first, mature]);
  await db.update(characters).set({ moderation: "hidden" }).where(eq(characters.id, first));
  assert.deepEqual(await visible(null), [second]);
  assert.equal((await actions.saveHomeLineup(config)).ok, false);
  const cleared = await actions.saveHomeLineup({ revision: config.revision, opening: [], later: [] });
  assert.ok(cleared.ok);
  assert.equal((await actions.saveHomeLineup({ ...config, opening: [second] })).ok, false);
  assert.deepEqual((await queries.readHomeLineups()).home, cleared.data);
  assert.deepEqual(await queries.homeLineup(null, "all", cleared.data), []);
  assert.equal((await db.select().from(adminActions)).length, 2);
});

test("영역별 저장·충돌·복원은 독립적이고 부스트 만료와 행사 종료를 우회할 수 없다", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T00:00:00Z") });
  const base = { creatorId: "maker", status: "published", visibility: "public", reviewStatus: "approved",
    publishedAt: new Date("2026-12-15T00:00:00Z"), isExclusive: true };
  const [a, b, regular] = await db.insert(characters).values([
    { ...base, name: "신작 A" }, { ...base, name: "신작 B" },
    { ...base, name: "수동 부스트", boostUntil: new Date("2026-12-23T00:00:00Z") },
  ]).returning({ id: characters.id });
  const [tag] = await db.insert(tags).values({ name: "크리스마스공모전" }).returning();
  await db.insert(characterTags).values([a, b].map(item => ({
    characterId: item.id, tagId: tag.id, enteredAt: base.publishedAt, taggedAt: base.publishedAt,
  })));
  const before = await queries.readHomeLineups();
  const christmas = { ...before.christmas, opening: [a.id, b.id] };
  const boost = { ...before.boost, opening: [b.id], later: [a.id] };
  actingUser = reader;
  assert.equal((await actions.saveHomeLineup(christmas, "christmas")).ok, false);
  actingUser = admin;
  assert.equal((await actions.saveHomeLineup(christmas, "invalid" as "boost")).ok, false);
  assert.equal((await actions.saveHomeLineup({ ...christmas, later: [regular.id] }, "christmas")).ok, false);
  assert.equal((await actions.saveHomeLineup({ ...boost, later: [second] }, "boost")).ok, false);
  const c = await actions.saveHomeLineup(christmas, "christmas");
  const s = await actions.saveHomeLineup(boost, "boost");
  assert.ok(c.ok && s.ok);
  assert.deepEqual(await queries.readHomeLineups(), { home: before.home, christmas: c.data, boost: s.data });
  assert.equal((await actions.saveHomeLineup(christmas, "christmas")).ok, false);
  assert.equal((await actions.saveHomeLineup(boost, "boost")).ok, false);
  const sections = await home.getHomeSections(null, "all");
  assert.equal(sections.find(row => row.kind === "contest")?.contestSlug, "christmas");
  // 홈 섹션에 '신작 부스트'를 추가하지 않아도 운영자가 켠 부스트가 보인다.
  const boosted = () => home.getHomeSections(null, "all").then(rows => rows.find(row => row.kind === "boost"));
  assert.equal((await boosted())?.id, "contest-boost");
  assert.ok((await boosted())?.items.some(item => item.id === regular.id));
  await db.insert(homeSections).values({ kind: "boost", title: "신작 부스트" });
  assert.equal((await boosted())?.items.length, 3);
  const newBoost = await actions.saveHomeLineup({ ...s.data, later: [regular.id, a.id] }, "boost");
  assert.ok(newBoost.ok);
  assert.equal((await actions.saveHomeLineup({ ...c.data, later: [regular.id] }, "christmas")).ok, false);
  t.mock.timers.setTime(Date.parse("2026-12-23T00:00:00Z"));
  assert.equal((await actions.saveHomeLineup(newBoost.data, "boost")).ok, false);
  assert.equal((await home.getHomeSections(null, "all")).find(row => row.kind === "boost")?.items.length, 2);
  t.mock.timers.setTime(Date.parse("2026-12-29T00:00:00Z"));
  assert.equal((await home.getHomeSections(null, "all")).some(row => row.kind === "boost"), false);
  const reset = await actions.saveHomeLineup({ ...newBoost.data, opening: [], later: [] }, "boost");
  assert.ok(reset.ok);
  assert.deepEqual((await queries.readHomeLineups()).christmas, c.data);
  t.mock.timers.setTime(Date.parse("2027-01-11T00:00:00Z"));
  assert.equal((await actions.saveHomeLineup(c.data, "christmas")).ok, false);
  assert.equal((await home.getHomeSections(null, "all")).some(row => row.kind === "contest"), false);
});

test("공개 표지 심사와 철회는 인증한 관리자만 할 수 있고, 작품·표지·제목이 달라지면 내린다", async () => {
  const imageUrl = "/files/u/maker/public.webp";
  const row = { id: mature, name: "성인", creatorId: "maker", imageUrl };
  const stamp = covers.coverStamp(row)!;
  const intro = "공개용으로 따로 쓴 소개";
  const visible = { ...reader, adultContentVisible: true };
  const approved = { id: mature, name: row.name, imageUrl, intro, isExclusive: false };
  const list = () => covers.publicCovers(null, true);
  const change = (data: Partial<typeof characters.$inferInsert>) => db.update(characters).set(data).where(eq(characters.id, mature));
  await change({ coverImage: imageUrl, description: "비공개 원문", tagline: "비공개 한 줄", pairing: "bl" });
  assert.deepEqual(await list(), []);
  assert.equal(await covers.pendingCoverCount(), 1);
  for (actingUser of [null, visible, admin]) {
    assert.equal((await review.reviewPublicCover(mature, { stamp, intro })).ok, false);
    assert.equal((await review.reviewPublicCover(mature, null)).ok, false);
  }
  actingUser = { ...admin, adultVerified: true, adultContentVisible: true, showAdult: true };
  assert.equal((await review.reviewPublicCover(mature, { stamp, intro: "" })).ok, false);
  assert.equal((await review.reviewPublicCover(mature, { stamp, intro })).ok, true);
  assert.deepEqual(await list(), [approved]);
  assert.equal(await covers.pendingCoverCount(), 0);
  await change({ name: "제목을 바꾼 작품" });
  assert.equal(await covers.pendingCoverCount(), 1);
  await change({ name: row.name });
  assert.deepEqual(await covers.publicCovers(visible, true, { id: mature }), [approved]);
  assert.deepEqual(await covers.publicCovers(visible, true, { pairing: "gl" }), []);
  assert.deepEqual(await covers.publicCovers(null, false), []);
  assert.deepEqual(await covers.publicCovers({ ...visible, adultVerifiedAt: new Date(), showAdult: false }, true), []);
  assert.deepEqual(await covers.publicCovers(actingUser, true), []);
  assert.deepEqual((await queries.homeLineup(null, "all", { revision: null, opening: [mature], later: [] })), []);
  await db.insert(contentBlocks).values({ userId: reader.id, kind: "character", value: mature });
  assert.deepEqual(await covers.publicCovers(visible, true, { id: mature }), []);
  for (const patch of [{ name: "변경" }, { coverImage: "/files/u/maker/new.webp" },
    { moderation: "hidden" }, { visibility: "link" }, { reviewStatus: "pending" }, { isAdult: false },
    { images: [{ id: "test", url: imageUrl, emotion: "", hidden: true }] }]) {
    await change(patch);
    assert.deepEqual(await list(), []);
    assert.equal((await review.reviewPublicCover(mature, { stamp, intro })).ok, false);
    await change({ name: row.name, coverImage: imageUrl, moderation: "ok", visibility: "public", reviewStatus: "approved", isAdult: true, images: [] });
  }
  assert.equal((await review.reviewPublicCover(mature, null)).ok, true);
  assert.deepEqual(await list(), []);
});

test("웹 홈은 13번째 승인 표지까지 표시하되 일반 작품 목록에는 넣지 않는다", async () => {
  const works = Array.from({ length: 13 }, (_, i) => ({
    id: randomUUID(), name: `공개 표지 ${i}`, creatorId: "maker", isAdult: true, status: "published",
    visibility: "public", reviewStatus: "approved", coverImage: `/files/u/maker/card-${i}.webp`,
    publishedAt: new Date(2026, 10, i + 1),
  }));
  await db.insert(characters).values(works);
  await db.insert(appSettings).values(works.map(work => ({
    key: covers.coverPrefix + work.id,
    value: { version: 1, stamp: covers.coverStamp({ ...work, imageUrl: work.coverImage }), intro: "공개 소개" },
  })));
  const ids = works.map(work => work.id).reverse();
  assert.deepEqual((await covers.publicCovers(null, true, { pairing: "all" })).map(item => item.id), ids);
  assert.deepEqual(await queries.homeLineup(null, "all", { revision: null, opening: ids, later: [] }), []);
  assert.deepEqual(await covers.publicCovers(null, false), []);
});

test("새로 공개한 작품은 따로 켜지 않아도 7일 동안 신작 부스트에, 완성도를 갖췄으면 첫 화면 후보에 오른다", async t => {
  const now = Date.parse("2027-03-10T00:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const image = (id: string, hidden = false) => ({ id, url: `/files/u/maker/${id}.webp`, emotion: "", hidden });
  const images = Array.from({ length: 8 }, (_, i) => image("full" + i));
  const scenarios = [{ id: "s1", title: "첫 만남", date: "", location: "", playGuide: "", replySuggestions: [],
    situation: "가".repeat(500), firstMessage: "나".repeat(300) }];
  const base = { creatorId: "maker", status: "published", visibility: "public", reviewStatus: "approved", pairing: "none" };
  const days = (n: number) => new Date(now - n * 86_400_000);
  const rows = await db.insert(characters).values([
    { ...base, name: "완성 신작", publishedAt: days(1), description: "다".repeat(800), images, scenarios },
    { ...base, name: "빈약한 신작", publishedAt: days(1), description: "짧은 소개" },
    { ...base, name: "완성 구작", publishedAt: days(8), description: "다".repeat(800), images, scenarios },
    { ...base, name: "숨긴 그림뿐인 신작", publishedAt: days(2), description: "다".repeat(800), scenarios,
      images: images.map(item => ({ ...item, hidden: true })) },
    { ...base, name: "대화가 쌓인 구작", publishedAt: days(9), description: "다".repeat(800), images, scenarios, chatCount: 50 },
    { ...base, name: "성인 신작", publishedAt: days(1), isAdult: true, description: "다".repeat(800), images, scenarios },
    { ...base, name: "심사 전 신작", publishedAt: days(1), reviewStatus: "pending", description: "다".repeat(800), images, scenarios },
  ]).returning({ id: characters.id, name: characters.name });
  const boost = (await home.getHomeSections(null, "all")).find(row => row.kind === "boost");
  assert.deepEqual(boost?.items.map(item => item.name).sort(), ["빈약한 신작", "숨긴 그림뿐인 신작", "완성 신작"]);

  const { works, fresh } = await picks.homePicks(null, "all");
  assert.deepEqual(fresh.map(item => item.name), ["완성 신작"]);
  const mine = new Set(rows.map(row => row.id));
  const order = works.filter(item => mine.has(item.id)).map(item => item.name);
  assert.deepEqual(order, ["완성 신작", "대화가 쌓인 구작", "완성 구작", "숨긴 그림뿐인 신작", "빈약한 신작"]);
  t.mock.timers.setTime(now + 6 * 86_400_000);
  assert.deepEqual((await picks.homePicks(null, "all")).fresh, []);
});
