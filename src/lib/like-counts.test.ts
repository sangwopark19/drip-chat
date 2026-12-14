import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, likes, user } from "@/db/schema";
import { recountLikesBy } from "@/lib/like-counts";

/*
 * 좋아요 수 다시 세기: 제작자 본인·관리자의 좋아요는 세지 않고, 권한이 바뀐 사람이 좋아요한 캐릭터만 다시 센다.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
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

const likeCountOf = async (id: string) => (await db.select({ n: characters.likeCount }).from(characters).where(eq(characters.id, id)))[0].n;

describe("좋아요 수 다시 세기 (recountLikesBy)", () => {
  test("관리자에서 일반으로 바뀐 사람의 좋아요가 세는 대상에 들어간다 (해제할 때 다른 사람 몫을 빼지 않도록)", async () => {
    const creator = await newUser();
    const admin = await newUser("admin");
    const fan = await newUser();
    // 토글 규칙대로 쌓인 값: 제작자 본인·관리자 좋아요는 세지 않아 팬 1명만 센다
    const character = await newCharacter(creator, 1);
    await db.insert(likes).values([
      { userId: creator, characterId: character },
      { userId: admin, characterId: character },
      { userId: fan, characterId: character },
    ]);

    await db.update(user).set({ role: "user" }).where(eq(user.id, admin));
    assert.equal(await recountLikesBy(admin), 1);
    assert.equal(await likeCountOf(character), 2, "이제 일반 이용자인 사람과 팬을 세고 제작자 본인은 세지 않는다");
  });

  test("일반에서 관리자로 바뀐 사람의 좋아요는 빠지고, 그 사람이 좋아요하지 않은 캐릭터는 건드리지 않는다", async () => {
    const creator = await newUser();
    const promoted = await newUser();
    const fan = await newUser();
    const liked = await newCharacter(creator, 2);
    const untouched = await newCharacter(creator, 7);
    await db.insert(likes).values([
      { userId: promoted, characterId: liked },
      { userId: fan, characterId: liked },
      { userId: fan, characterId: untouched },
    ]);

    await db.update(user).set({ role: "admin" }).where(eq(user.id, promoted));
    assert.equal(await recountLikesBy(promoted), 1);
    assert.equal(await likeCountOf(liked), 1);
    assert.equal(await likeCountOf(untouched), 7);
  });
});
