import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { imageGenerations, user } from "@/db/schema";
import { checkImageUrls } from "./media-ownership";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: "creator", name: "테스트", email: "creator@test.local" });
});
after(() => closeDb());

it("성인 초안을 전체 이용가로 전환할 때 기존 AI 썸네일과 에셋도 다시 확인한다", async () => {
  const cover = "/files/gen/creator/cover.webp";
  const normal = "/files/gen/creator/normal.webp";
  const safe = ["/seed/cover.webp", "/files/u/creator/face.webp", normal];
  await db.insert(imageGenerations).values([
    { userId: "creator", url: cover, modelId: "m", prompt: "cover", isAdult: true },
    { userId: "creator", url: normal, modelId: "m", prompt: "normal", isAdult: false },
  ]);
  const urls = [...safe, cover];
  const opts = { adult: false, existing: urls, wasAdult: true };
  assert.match((await checkImageUrls("creator", urls, opts)) ?? "", /성인 이미지/);
  assert.equal(await checkImageUrls("creator", safe, opts), null);
  assert.equal(await checkImageUrls("creator", urls, { ...opts, adult: true }), null);
  assert.ok(await checkImageUrls("creator", ["/seed/other.webp"], opts));
});
