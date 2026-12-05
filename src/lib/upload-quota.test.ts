import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { eq, like } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { betaCreatorRecipients, characterDrafts, characters, rateLimits, storageDeletions, user } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { rateLimitUsage } from "@/lib/rate-limit";
import { uploadQuotaKey, uploadReceiptKey } from "./upload-limits";
import { recordUploadReceipt, releaseUploads, uploadAccountKindOf } from "./upload-quota";

/*
 * 같은 날 지운 업로드의 한도 돌려주기와 계정 종류 판정. 메모리 PGlite에 실제 마이그레이션을 적용하고,
 * Supabase Storage 삭제 API는 fetch를 바꿔 메모리 버킷으로 흉내 낸다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.STORAGE_DRIVER = "supabase";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
process.env.SUPABASE_STORAGE_BUCKET = "uploads";

const API = "https://test.supabase.co/storage/v1";
const url = (key: string) => `${API}/object/public/uploads/${key}`;

const bucket = new Set<string>();
let failDelete = false;
const realFetch = globalThis.fetch;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = String(input);
    const method = init?.method ?? "GET";
    if (method === "DELETE" && target === `${API}/object/uploads`) {
      if (failDelete) return new Response("boom", { status: 500 });
      const body = JSON.parse(String(init?.body ?? "{}")) as { prefixes?: string[] };
      for (const key of body.prefixes ?? []) bucket.delete(key);
      return Response.json([]);
    }
    throw new Error(`예상하지 못한 요청 ${method} ${target}`);
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await closeDb();
});
beforeEach(async () => {
  bucket.clear();
  failDelete = false;
  await db.delete(storageDeletions);
  await db.delete(rateLimits);
});

async function makeUser(over: Partial<typeof user.$inferInsert> = {}) {
  const id = nanoid();
  await db.insert(user).values({ id, name: "테스터", email: `${id}@test.local`, ...over });
  return id;
}

/** /api/upload처럼 한도를 쓰고 파일과 영수증을 남긴다 */
async function upload(userId: string, kb: number, name = nanoid()) {
  const key = `u/${userId}/${name}.png`;
  await rateLimitUsage(uploadQuotaKey(userId, kstDay()), 90_000, kb);
  bucket.add(key);
  await recordUploadReceipt(key, kb);
  return url(key);
}

async function usedKb(userId: string) {
  const [row] = await db.select({ count: rateLimits.count }).from(rateLimits).where(eq(rateLimits.key, uploadQuotaKey(userId, kstDay())));
  return row?.count ?? 0;
}

const receipts = async () => (await db.select({ key: rateLimits.key }).from(rateLimits).where(like(rateLimits.key, "upload-file:%"))).length;

describe("같은 날 지운 업로드의 한도 돌려주기", () => {
  test("오늘 올리고 어디서도 쓰지 않는 내 파일은 지우고 한도를 돌려준다. 두 번 돌려주지 않는다", async () => {
    const me = await makeUser();
    const a = await upload(me, 300);
    await upload(me, 200);
    assert.equal(await usedKb(me), 500);
    assert.equal(await releaseUploads(me, [a, a]), 300);
    assert.equal(await usedKb(me), 200);
    assert.equal(bucket.has(`u/${me}/${a.split("/").pop()}`), false);
    assert.equal(await releaseUploads(me, [a]), 0);
    assert.equal(await usedKb(me), 200);
  });

  test("남의 파일·영수증 없는 파일(어제 올림 등)·외부 주소는 건드리지 않는다", async () => {
    const me = await makeUser();
    const other = await makeUser();
    const theirs = await upload(other, 100);
    bucket.add(`u/${me}/old.png`);
    assert.equal(await releaseUploads(me, [theirs, url(`u/${me}/old.png`), "https://example.com/x.png", "/seed/a.png"]), 0);
    assert.equal(bucket.size, 2);
    assert.equal(await usedKb(other), 100);
    // 지난 영수증(자정이 지남)도 돌려주지 않는다.
    const stale = `u/${me}/stale.png`;
    bucket.add(stale);
    await db.insert(rateLimits).values({ key: uploadReceiptKey(stale), count: 50, resetAt: new Date(Date.now() - 1000) });
    assert.equal(await releaseUploads(me, [url(stale)]), 0);
    assert.equal(bucket.has(stale), true);
  });

  test("저장된 캐릭터나 임시 저장 내역이 쓰는 파일은 지우지 않고 영수증을 되돌려 놓는다", async () => {
    const me = await makeUser();
    const inCharacter = await upload(me, 100);
    const inDraft = await upload(me, 100);
    await db.insert(characters).values({ creatorId: me, name: "윤재", images: [{ id: "i0", url: inCharacter, emotion: "기본" }] });
    await db.insert(characterDrafts).values({ userId: me, name: "윤재", data: { images: [{ id: "i1", url: inDraft, emotion: "기쁨" }] } });
    assert.equal(await releaseUploads(me, [inCharacter, inDraft]), 0);
    assert.equal(bucket.size, 2);
    assert.equal(await receipts(), 2);
    assert.equal(await usedKb(me), 200);
  });

  test("저장소에서 지우지 못하면 돌려주지 않고 영수증을 남기고 정리 대기열에 쌓는다", async () => {
    const me = await makeUser();
    const a = await upload(me, 100);
    failDelete = true;
    assert.equal(await releaseUploads(me, [a]), 0);
    assert.equal(await usedKb(me), 100);
    assert.equal(await receipts(), 1);
    assert.equal((await db.select().from(storageDeletions)).length, 1);
    failDelete = false;
    assert.equal(await releaseUploads(me, [a]), 100);
  });
});

describe("업로드 한도의 계정 종류", () => {
  test("등급이 없어도 파운딩·클로즈베타 선정 제작자는 제작자 한도를 쓴다", async () => {
    const plain = await makeUser();
    assert.equal(await uploadAccountKindOf({ id: plain, role: "user", creatorGrade: "none" }), "member");
    assert.equal(await uploadAccountKindOf({ id: plain, role: "user", creatorGrade: "sprout" }), "creator");
    const founding = await makeUser({ foundingStatus: "active" });
    assert.equal(await uploadAccountKindOf({ id: founding, role: "user", creatorGrade: "none" }), "creator");
    const beta = await makeUser();
    await db.insert(betaCreatorRecipients).values({ emailHash: nanoid(), grantedUserId: beta, grantedAt: new Date() });
    assert.equal(await uploadAccountKindOf({ id: beta, role: "user", creatorGrade: "none" }), "creator");
    const pending = await makeUser();
    await db.insert(betaCreatorRecipients).values({ emailHash: nanoid(), grantedUserId: pending });
    assert.equal(await uploadAccountKindOf({ id: pending, role: "user", creatorGrade: "none" }), "member");
  });
});
