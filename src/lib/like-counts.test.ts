import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, likes, user } from "@/db/schema";
import { publicLikeCount, recountLikesBy, toggleCharacterLike } from "@/lib/like-counts";

// 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

export async function connection() {}
let rankCharacters: typeof import("@/lib/queries/characters").rankCharacters;

before(async () => {
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["next/server", "next/navigation", "@/lib/auth"].includes(id)) {
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      }
      return next(id, context);
    },
  });
  try {
    ({ rankCharacters } = await import("@/lib/queries/characters"));
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function newUser(role = "user") {
  const id = `u_${nanoid(10)}`;
  await db.insert(user).values({ id, name: `이용자${id.slice(-3)}`, email: `${id}@t.io`, emailVerified: true, role });
  return id;
}

async function newCharacter(creatorId: string, likeCount: number) {
  const [row] = await db
    .insert(characters)
    .values({ creatorId, name: "캐릭터", status: "published", visibility: "public", publishedAt: new Date(), likeCount })
    .returning({ id: characters.id });
  return row.id;
}

async function likeCountOf(id: string) {
  const [row] = await db
    .select({ stored: characters.likeCount, public: publicLikeCount })
    .from(characters)
    .where(eq(characters.id, id));
  return row;
}

async function changeRole(id: string, role: "user" | "admin") {
  return db.transaction(async (tx) => {
    await tx.update(user).set({ role }).where(eq(user.id, id));
    return recountLikesBy(id, tx);
  });
}

describe("캐릭터 좋아요 공개 집계", () => {
  test("기간 랭킹에는 기간 내 제작자 본인 좋아요만 보태고 관리자 좋아요는 제외한다", async () => {
    const creator = await newUser();
    const fan = await newUser();
    const admin = await newUser("admin");
    const recent = await newCharacter(creator, 0);
    const older = await newCharacter(fan, 1);
    await db.insert(likes).values([
      { userId: creator, characterId: recent, createdAt: new Date("2026-12-18T01:00:00Z") },
      { userId: admin, characterId: recent, createdAt: new Date("2026-12-18T01:00:00Z") },
      { userId: fan, characterId: older, createdAt: new Date("2026-12-16T01:00:00Z") },
      { userId: creator, characterId: older, createdAt: new Date("2026-12-16T01:00:00Z") },
    ]);

    const options = { viewer: null, hours: null, sort: "likes" } as const;
    const totals = await rankCharacters(options);
    assert.deepEqual(totals.map(({ id, score }) => [id, score]), [[older, 2], [recent, 1]]);

    const period = await rankCharacters({ ...options, since: new Date("2026-12-18T00:00:00Z") });
    assert.deepEqual(period.map(({ id, score }) => [id, score]), [[recent, 1], [older, 0]]);
  });

  test("이미 저장된 제작자 본인의 좋아요를 세고, 누르기와 취소를 공개 수치에 반영한다", async () => {
    const creator = await newUser();
    const fan = await newUser();
    const admin = await newUser("admin");
    const character = await newCharacter(creator, 1);
    await db.insert(likes).values([
      { userId: creator, characterId: character },
      { userId: fan, characterId: character },
      { userId: admin, characterId: character },
    ]);

    assert.deepEqual(await likeCountOf(character), { stored: 1, public: 2 });
    assert.deepEqual(await toggleCharacterLike(creator, character), { liked: false, likeCount: 1 });
    assert.deepEqual(await toggleCharacterLike(creator, character), { liked: true, likeCount: 2 });
    assert.deepEqual(await toggleCharacterLike(fan, character), { liked: false, likeCount: 1 });
    assert.deepEqual(await toggleCharacterLike(fan, character), { liked: true, likeCount: 2 });
    assert.deepEqual(await toggleCharacterLike(admin, character), { liked: false, likeCount: 2 });
    assert.deepEqual(await toggleCharacterLike(admin, character), { liked: true, likeCount: 2 });
    assert.deepEqual(await likeCountOf(character), { stored: 1, public: 2 });
  });

  test("제작자가 관리자로 바뀌면 본인 작품과 타인의 작품에서 좋아요가 빠지고 일반 권한으로 돌아오면 복구된다", async () => {
    const creator = await newUser();
    const fan = await newUser();
    const own = await newCharacter(creator, 1);
    const another = await newCharacter(fan, 1);
    const untouched = await newCharacter(fan, 7);
    await db.insert(likes).values([
      { userId: creator, characterId: own },
      { userId: fan, characterId: own },
      { userId: creator, characterId: another },
    ]);

    assert.equal(await changeRole(creator, "admin"), 2);
    assert.deepEqual(await likeCountOf(own), { stored: 1, public: 1 });
    assert.deepEqual(await likeCountOf(another), { stored: 0, public: 0 });
    assert.deepEqual(await likeCountOf(untouched), { stored: 7, public: 7 });

    assert.equal(await changeRole(creator, "user"), 2);
    assert.deepEqual(await likeCountOf(own), { stored: 1, public: 2 });
    assert.deepEqual(await likeCountOf(another), { stored: 1, public: 1 });
    assert.deepEqual(await toggleCharacterLike(creator, another), { liked: false, likeCount: 0 });
  });
});
