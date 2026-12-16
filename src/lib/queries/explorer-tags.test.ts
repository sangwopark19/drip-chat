import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, characterTags, contentBlocks, tags, user } from "@/db/schema";
import type { CurrentUser } from "@/lib/session";

export async function connection() {}
let queries: typeof import("./characters");

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/server" || id === "next/navigation" || id === "@/lib/auth") {
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      }
      return next(id, context);
    },
  });
  try {
    queries = await import("./characters");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(closeDb);

test("대표 순서와 인기 80개, 미사용 대표 태그, 성인·차단 조건을 한 조회에서도 유지한다", async () => {
  await db.insert(user).values({ id: "reader", name: "독자", email: "reader@example.invalid" });
  const [plain, adult, blocked] = await db.insert(characters).values([false, true, false].map(isAdult => ({
    creatorId: "reader", status: "published", reviewStatus: "approved", isAdult,
  }))).returning();
  const names = ["unused", "blocked", "shared", "adult", ...Array.from({ length: 81 }, (_, i) => "other" + i)];
  const rows = await db.insert(tags).values(names.map((name, i) => ({
    name, isPrimary: i < 3, sortOrder: 3 - i,
  }))).returning();
  await db.insert(characterTags).values([
    ...rows.slice(4).map(tag => ({ characterId: plain.id, tagId: tag.id })),
    { characterId: plain.id, tagId: rows[2].id },
    { characterId: blocked.id, tagId: rows[2].id },
    { characterId: blocked.id, tagId: rows[1].id },
    { characterId: adult.id, tagId: rows[3].id },
  ]);
  await db.insert(contentBlocks).values({ userId: "reader", kind: "tag", value: "blocked" });
  const reader = { id: "reader", adultContentVisible: true, adultVerified: true, showAdult: true } as CurrentUser;
  for (const viewer of [null, reader]) {
    const { primary, popular } = await queries.explorerTags(viewer);
    assert.deepEqual(primary.map(p => p.name), viewer ? ["shared", "unused"] : ["shared", "blocked", "unused"]);
    assert.equal(popular.length, 80);
    assert.deepEqual(popular, await queries.popularTags(80, viewer));
    assert.equal(popular.some(p => p.name === "adult"), !!viewer);
    assert.equal(popular.some(p => p.name === "blocked"), !viewer);
    if (!viewer) assert.deepEqual(popular[0], { name: "shared", count: 2 });
  }
});
