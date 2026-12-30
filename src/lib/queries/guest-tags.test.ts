import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, characterTags, tags, user } from "@/db/schema";

export async function connection() {}
let queries: typeof import("./characters");
let guest: typeof import("./guest-tags");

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
    guest = await import("./guest-tags");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: "maker", name: "제작자", email: "maker@example.invalid" });
  const base = { creatorId: "maker", status: "published", reviewStatus: "approved" } as const;
  const works = await db.insert(characters).values([
    { ...base, name: "a", chatCount: 5, likeCount: 1, publishedAt: new Date("2026-12-01") },
    { ...base, name: "b", chatCount: 9, likeCount: 7, publishedAt: new Date("2026-11-01") },
    { ...base, name: "c", chatCount: 1, likeCount: 3, publishedAt: new Date("2026-12-20") },
    { ...base, name: "d", chatCount: 2, likeCount: 2, publishedAt: null },
    { ...base, name: "adult", chatCount: 99, isAdult: true },
    { ...base, name: "draft", chatCount: 98, status: "draft" },
    { ...base, name: "link", chatCount: 97, visibility: "link" },
  ]).returning();
  const [x, y, upper] = await db.insert(tags).values([{ name: "x", isPrimary: true }, { name: "y" }, { name: "Y" }]).returning();
  await db.insert(characterTags).values([
    ...works.map((w) => ({ characterId: w.id, tagId: x.id })),
    ...works.filter((w) => w.name !== "a").map((w) => ({ characterId: w.id, tagId: y.id })),
    { characterId: works[0].id, tagId: upper.id },
  ]);
});
after(closeDb);

test("비회원 조합 결과는 DB에서 직접 읽은 목록과 순서까지 같다", async () => {
  for (const sort of ["popular", "likes", "new"] as const) {
    for (const tagsAll of [["x"], ["x", "y"], ["y", "x"], ["x", "없는 태그"]]) {
      for (const limit of [2, 60]) {
        const want = await queries.listCharacters({ viewer: null, tagsAll, sort, limit });
        assert.deepEqual(await guest.guestTagWorks(tagsAll, sort, limit), want, `${sort} ${tagsAll} ${limit}`);
      }
    }
  }
  assert.deepEqual((await guest.guestTagWorks(["x"], "popular", 60)).map((c) => c.name), ["b", "a", "d", "c"]);
  // 대소문자만 다른 태그를 단 작품(a)도 같은 태그로 찾는다.
  assert.deepEqual((await guest.guestTagWorks(["x", "y"], "popular", 60)).map((c) => c.name), ["b", "a", "d", "c"]);
  const { primary, popular } = await guest.guestTags();
  assert.deepEqual({ primary, popular }, await queries.explorerTags(null));
  assert.deepEqual(popular, [{ name: "x", count: 4 }, { name: "y", count: 4 }]);
});

test("기억한 동안은 DB를 읽지 않고, 실패하면 5분까지만 마지막 값을 쓴다", async (t) => {
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const log = t.mock.method(console, "error", () => {});
  guest.clearGuestTags();
  try {
    await guest.guestTags();
    await db.execute(sql`alter table characters rename to characters_gone`);
    // 조합이 달라도 같은 값에서 거르므로 표가 없어도 답한다.
    await Promise.all(["popular", "likes", "new"].map((s) => guest.guestTagWorks(["x"], s as "popular", 60)));
    assert.equal(log.mock.callCount(), 0);
    mock.timers.tick(31_000);
    assert.equal((await guest.guestTagWorks(["x"], "popular", 60)).length, 4);
    await guest.guestTags();
    assert.equal(log.mock.callCount(), 1, "실패 뒤 10초 동안 다시 묻지 않는다");
    mock.timers.tick(5 * 60_000);
    await assert.rejects(guest.guestTags(), /guest_tags_unavailable/);
    await db.execute(sql`alter table characters_gone rename to characters`);
    mock.timers.tick(11_000);
    assert.equal((await guest.guestTagWorks(["x"], "popular", 60)).length, 4);
  } finally {
    mock.timers.reset();
  }
});
