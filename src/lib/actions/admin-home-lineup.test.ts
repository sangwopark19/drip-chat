import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adminActions, appSettings, characters, contentBlocks, user } from "@/db/schema";
import { HOME_PAGE_SIZE } from "@/lib/discover";
import type { CurrentUser } from "@/lib/session";

let actingUser: CurrentUser | null = null;
export async function getCurrentUser() { return actingUser; }
export async function connection() {}
const invalidated: string[] = [];
export function revalidatePath(path: string) { invalidated.push(path); }
let queries: typeof import("@/lib/queries/home-lineup");
let actions: typeof import("./admin-home-lineup");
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
    queries = await import("@/lib/queries/home-lineup");
    actions = await import("./admin-home-lineup");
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
  const initial = await queries.readHomeLineup();
  assert.equal(initial.revision, null);
  assert.equal(initial.opening.length, 11);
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
  assert.equal((await db.select().from(appSettings).where(eq(appSettings.key, queries.HOME_LINEUP_KEY))).length, 0);
  assert.equal((await db.select().from(adminActions)).length, 0);
});

test("첫 저장과 수정의 충돌을 막고, 빈 편성도 유지하며, 조회 때 독자별 조건과 공개 상태를 다시 확인한다", async () => {
  actingUser = admin;
  const saved = await actions.saveHomeLineup(valid);
  assert.ok(saved.ok);
  assert.deepEqual(invalidated, ["/", "/admin/home-lineup"]);
  assert.equal((await actions.saveHomeLineup({ ...valid, opening: [] })).ok, false);
  const config = await queries.readHomeLineup();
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
  assert.deepEqual(await queries.readHomeLineup(), cleared.data);
  assert.deepEqual(await queries.homeLineup(null, "all", cleared.data), []);
  assert.equal((await db.select().from(adminActions)).length, 2);
});
