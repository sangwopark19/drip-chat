import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { banners, characterDrafts, characters, chatRooms, imageGenerations, messages, posts, siteEvents, siteEventRevisions, storageDeletions, user } from "@/db/schema";
import { WITHDRAWAL_GRACE_DAYS } from "@/lib/config";
import { reviewWork, submitWork } from "./access/works";
import { characterFileUrls } from "./character-files";
import {
  draftFileUrls,
  droppedUrls,
  purgeStorageDeletions,
  queueRoomFiles,
  queueStorageDeletion,
  queueStorageFolders,
  roomStorageFolder,
  userStorageFolders,
} from "./storage-cleanup";
import { purgeWithdrawnAccounts } from "./withdrawal";

/*
 * 저장소 파일 정리 테스트: 대기열 쌓기(저장소 주소만), 쓰는 곳이 남은 파일 보존, 대화방·탈퇴 계정 폴더 삭제, 실패 시 재시도.
 * 메모리 PGlite에 실제 마이그레이션을 적용하고, Supabase Storage API는 fetch를 바꿔 메모리 버킷으로 흉내 낸다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.STORAGE_DRIVER = "supabase";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
process.env.SUPABASE_STORAGE_BUCKET = "uploads";

const API = "https://test.supabase.co/storage/v1";
const url = (key: string) => `${API}/object/public/uploads/${key}`;
const DAY_MS = 86_400_000;

/** 메모리 버킷: 파일 키 집합. failDelete면 삭제 요청이 500으로 실패한다 */
const bucket = new Set<string>();
let failDelete = false;
const realFetch = globalThis.fetch;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = String(input);
    const method = init?.method ?? "GET";
    const body = JSON.parse(String(init?.body ?? "{}")) as { prefix?: string; limit?: number; offset?: number; prefixes?: string[] };
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer service-key");
    if (method === "POST" && target === `${API}/object/list/uploads`) {
      // 목록 API처럼 접두어를 폴더로 읽어 바로 아래 항목만 이름순으로 돌려준다(하위 폴더는 id null).
      const folder = `${body.prefix}/`;
      const names = new Map<string, string | null>();
      for (const key of bucket) {
        if (!key.startsWith(folder)) continue;
        const rest = key.slice(folder.length);
        const slash = rest.indexOf("/");
        names.set(slash < 0 ? rest : rest.slice(0, slash), slash < 0 ? nanoid() : null);
      }
      const page = [...names].sort(([a], [b]) => a.localeCompare(b)).slice(body.offset, (body.offset ?? 0) + (body.limit ?? 100));
      return Response.json(page.map(([name, id]) => ({ name, id })));
    }
    if (method === "DELETE" && target === `${API}/object/uploads`) {
      if (failDelete) return new Response("boom", { status: 500 });
      for (const key of body.prefixes ?? []) bucket.delete(key);
      return Response.json((body.prefixes ?? []).map((name) => ({ name })));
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
});

async function makeUser() {
  const id = nanoid();
  await db.insert(user).values({ id, name: "테스터", email: `${id}@test.local` });
  return id;
}

async function makeCharacter(creatorId: string, imageUrls: string[] = []) {
  const [c] = await db
    .insert(characters)
    .values({ creatorId, name: "윤서진", status: "published", images: imageUrls.map((u, i) => ({ id: `i${i}`, url: u, emotion: "기본" })) })
    .returning({ id: characters.id });
  return c.id;
}

async function makeRoom(userId: string, characterId: string) {
  const [r] = await db.insert(chatRooms).values({ userId, characterId }).returning({ id: chatRooms.id });
  return r.id;
}

/** 파일을 버킷에 올리고 공개 주소를 돌려준다 */
function upload(key: string) {
  bucket.add(key);
  return url(key);
}

const queued = async () => (await db.select({ key: storageDeletions.key }).from(storageDeletions)).map((r) => r.key).sort();

describe("대기열 쌓기", () => {
  test("설정된 저장소의 앱 폴더 주소만 키로 바꿔 한 번씩 쌓는다 (시드·외부 주소는 건너뜀)", async () => {
    await queueStorageDeletion(db, [
      url("u/a/x.png"),
      url("u/a/x.png"),
      url("gen/a/y.webp"),
      "/seed/characters/a.webp",
      "https://evil.example/u/a/x.png",
      url("other/z.png"),
      url("u/a/../b.png"),
      null,
      undefined,
    ]);
    await queueStorageFolders(db, ["tts/room", ...userStorageFolders("a")]);
    assert.deepEqual(await queued(), ["gen/a/", "gen/a/y.webp", "tts/room/", "u/a/", "u/a/x.png"]);
  });

  test("바꾸거나 뺀 주소만 고른다", () => {
    assert.deepEqual(droppedUrls(["a", "b", "b", "c"], ["c", "d"]), ["a", "b"]);
    assert.deepEqual(droppedUrls(["a"], ["a"]), []);
  });
});

describe("정기 작업 파일 삭제", () => {
  test("앱 공개 승인본을 대체한 후에만 이전 그림을 정리한다", async () => {
    const me = await makeUser();
    const key = `u/${me}/first.png`;
    const first = upload(key);
    const id = await makeCharacter(me, [first]);
    const v1 = await submitWork(db, me, id);
    assert.ok(await reviewWork(db, v1.id, "approved"));
    await db.update(characters).set({ images: [] }).where(eq(characters.id, id));
    await queueStorageDeletion(db, [first]);
    const v2 = await submitWork(db, me, id);
    await purgeStorageDeletions();
    assert.ok(bucket.has(key));
    assert.ok(await reviewWork(db, v2.id, "approved"));
    await purgeStorageDeletions();
    assert.ok(!bucket.has(key));
  });

  test("관리자 이벤트와 이전 판에서 사용하는 그림을 보존한다", async () => {
    const current = upload("u/editor/current.jpg");
    const old = upload("u/editor/previous.jpg");
    await db.insert(siteEvents).values({ slug: "winter", data: { image: { src: current } } });
    await db.insert(siteEventRevisions).values({ slug: "winter", data: { image: { src: old } } });
    await queueStorageDeletion(db, [current, old]);
    await purgeStorageDeletions();
    assert.ok(bucket.has("u/editor/current.jpg"));
    assert.ok(bucket.has("u/editor/previous.jpg"));
  });

  test("다른 행이 아직 쓰는 파일은 남기고 대기열에서만 빼며, 쓰는 곳이 없는 파일만 지운다", async () => {
    const me = await makeUser();
    const shared = upload(`u/${me}/shared.png`);
    const generated = upload(`gen/${me}/album.webp`);
    const drafted = upload(`u/${me}/draft.png`);
    const posted = upload(`u/${me}/post.png`);
    const profile = upload(`u/${me}/profile.png`);
    const banner = upload(`u/${me}/banner.png`);
    const deletedCharacter = upload(`u/${me}/deleted.png`);
    const orphan = upload(`u/${me}/orphan.png`);
    const orphanGenerated = upload(`gen/${me}/orphan.webp`);

    // 복제한 캐릭터가 같은 파일을 쓴다. 원본에서 이미지를 바꿔도 복제본이 쓰므로 남긴다.
    await makeCharacter(me, [shared]);
    const removedFrom = await makeCharacter(me, [shared, orphan]);
    await db.update(characters).set({ images: [] }).where(eq(characters.id, removedFrom));
    const deleted = await makeCharacter(me, [deletedCharacter]);
    await db.update(characters).set({ status: "deleted" }).where(eq(characters.id, deleted));
    await db.insert(imageGenerations).values({ userId: me, prompt: "앨범", modelId: "m", url: generated });
    await db.insert(characterDrafts).values({ userId: me, data: { name: "초안", images: [{ id: "d", url: drafted, emotion: "" }] } });
    await db.insert(posts).values({ authorId: me, content: "글", images: [posted] });
    await db.update(user).set({ image: profile }).where(eq(user.id, me));
    await db.insert(banners).values({ title: "배너", imageUrl: banner });

    await queueStorageDeletion(db, [shared, generated, drafted, posted, profile, banner, deletedCharacter, orphan, orphanGenerated]);
    assert.deepEqual(await purgeStorageDeletions(), { removed: 2, kept: 7, failed: 0 });
    assert.deepEqual(
      [...bucket].sort(),
      [`gen/${me}/album.webp`, ...["banner", "deleted", "draft", "post", "profile", "shared"].map((n) => `u/${me}/${n}.png`)].sort(),
    );
    assert.deepEqual(await queued(), [], "남긴 파일도 대기열에서 뺀다(쓰는 행이 주소를 놓을 때 다시 쌓인다)");
  });

  test("목록 썸네일은 캐릭터·편집 초안이 쓰는 동안 남기고, 아무도 쓰지 않으면 지운다", async () => {
    const me = await makeUser();
    const cover = upload(`u/${me}/cover.png`);
    const draftCover = upload(`u/${me}/draft-cover.png`);
    const dropped = upload(`u/${me}/old-cover.png`);
    const id = await makeCharacter(me, [upload(`u/${me}/face.png`)]);
    await db.update(characters).set({ coverImage: cover }).where(eq(characters.id, id));
    await db.insert(characterDrafts).values({ userId: me, data: { name: "초안", images: [], coverImage: draftCover } });

    await queueStorageDeletion(db, [cover, draftCover, dropped]);
    assert.deepEqual(await purgeStorageDeletions(), { removed: 1, kept: 2, failed: 0 });
    assert.ok(bucket.has(`u/${me}/cover.png`) && bucket.has(`u/${me}/draft-cover.png`));
    assert.ok(!bucket.has(`u/${me}/old-cover.png`));
  });

  test("캐릭터와 수정 초안의 조정 전 원본에 업로드 한도 반환이나 삭제를 적용하지 않는다", async () => {
    const me = await makeUser();
    const source = upload(`u/${me}/main.png`);
    const other = upload(`u/${me}/draft.png`);
    const url = upload(`u/${me}/crop.png`);
    const main = { source, url, turn: 1, zoom: 2, x: 0.4, y: 0.5 };
    const id = await makeCharacter(me, [url]);
    await db.update(characters).set({ imageCrops: { main } }).where(eq(characters.id, id));
    const data = { images: [], imageCrops: { cover: { ...main, source: other } } };
    await db.insert(characterDrafts).values({ userId: me, data });
    assert.deepEqual(draftFileUrls(data), [other]);
    assert.deepEqual(characterFileUrls({ images: [{ url }], imageCrops: { main } }), [url, source]);
    await queueStorageDeletion(db, [source, other]);
    assert.deepEqual(await purgeStorageDeletions(), { removed: 0, kept: 2, failed: 0 });
  });

  test("캐릭터·초안의 파일 주소에 썸네일을 함께 넣는다", () => {
    const images = [{ url: "a" }, { url: "b" }];
    assert.deepEqual(characterFileUrls({ images, coverImage: "c" }), ["a", "b", "c"]);
    assert.deepEqual(characterFileUrls({ images, coverImage: "" }), ["a", "b"]);
    assert.deepEqual(draftFileUrls({ images: [{ id: "x", url: "a", emotion: "" }], cover: "c" }), ["a", "c"]);
    assert.deepEqual(draftFileUrls({ images: null, cover: null }), []);
  });

  test("장면 이미지·음성은 그 사용자 대화방(분기한 방 포함)이 쓰는 동안 남기고, 방을 지우면 지운다", async () => {
    const me = await makeUser();
    const other = await makeUser();
    const character = await makeCharacter(other);
    const room = await makeRoom(me, character);
    const scene = upload(`gen/${me}/scene.webp`);
    const voice = upload(`tts/${room}/m1-hash.mp3`);
    upload(`tts/${room}/m1-oldhash.mp3`);
    const [generation] = await db
      .insert(imageGenerations)
      .values({ userId: me, roomId: room, messageId: "m1", prompt: "장면", modelId: "m", url: scene })
      .returning({ id: imageGenerations.id });
    await db.insert(messages).values({
      id: "m1",
      roomId: room,
      role: "assistant",
      content: "답변",
      attachments: [{ type: "image", url: scene, prompt: "장면", generationId: generation.id }],
      audio: { url: voice, hash: "hash" },
    });

    // 앨범에서 지워도 메시지가 쓰고, 다시 만든 음성의 옛 파일만 지운다.
    await db.delete(imageGenerations).where(eq(imageGenerations.id, generation.id));
    await queueStorageDeletion(db, [scene]);
    await queueStorageFolders(db, [roomStorageFolder(room)]);
    assert.deepEqual(await purgeStorageDeletions(), { removed: 1, kept: 2, failed: 0 });
    assert.deepEqual([...bucket].sort(), [`gen/${me}/scene.webp`, `tts/${room}/m1-hash.mp3`]);

    // 남의 방 ID로는 쌓이지 않는다.
    await queueRoomFiles(db, other, [room]);
    assert.deepEqual(await queued(), []);

    // 분기한 방은 원래 방의 장면 이미지·음성 주소를 그대로 복사한다(branchRoom). 원래 방을 지워도 분기한 방이 쓰면 남긴다.
    const [branch] = await db.insert(chatRooms).values({ userId: me, characterId: character, branchedFrom: room }).returning({ id: chatRooms.id });
    const [original] = await db.select().from(messages).where(eq(messages.id, "m1"));
    await db.insert(messages).values({ ...original, id: "m1-branch", roomId: branch.id });
    await queueRoomFiles(db, me, [room]);
    await db.delete(chatRooms).where(eq(chatRooms.id, room));
    assert.deepEqual(await queued(), [`gen/${me}/scene.webp`, `tts/${room}/`, `tts/${room}/m1-hash.mp3`]);
    assert.deepEqual(await purgeStorageDeletions(), { removed: 0, kept: 3, failed: 0 });
    assert.deepEqual([...bucket].sort(), [`gen/${me}/scene.webp`, `tts/${room}/m1-hash.mp3`]);

    // 분기한 방까지 지우면 다른 방 폴더에 있던 음성도 주소로 쌓여 지워진다.
    await queueRoomFiles(db, me, [branch.id]);
    await db.delete(chatRooms).where(eq(chatRooms.id, branch.id));
    assert.deepEqual(await queued(), [`gen/${me}/scene.webp`, `tts/${branch.id}/`, `tts/${room}/m1-hash.mp3`].sort());
    assert.deepEqual(await purgeStorageDeletions(), { removed: 2, kept: 0, failed: 0 });
    assert.equal(bucket.size, 0);
  });

  test("저장소 요청이 실패하면 실패 횟수를 올려 남기고 다음 실행에서 다시 지운다", async () => {
    const me = await makeUser();
    const orphan = upload(`u/${me}/orphan.png`);
    await queueStorageDeletion(db, [orphan]);

    failDelete = true;
    assert.deepEqual(await purgeStorageDeletions(), { removed: 0, kept: 0, failed: 1 });
    const [row] = await db.select().from(storageDeletions);
    assert.equal(row.attempts, 1);
    assert.ok(bucket.has(`u/${me}/orphan.png`));

    failDelete = false;
    assert.deepEqual(await purgeStorageDeletions(), { removed: 1, kept: 0, failed: 0 });
    assert.equal(bucket.size, 0);
    assert.deepEqual(await queued(), []);
  });
});

describe("탈퇴 계정", () => {
  test("계정을 지우면 업로드·AI 이미지·대화방 음성 폴더를 쌓고, 정기 작업이 다른 계정 파일과 아직 쓰는 파일은 남기고 지운다", async () => {
    const leaving = await makeUser();
    const reader = await makeUser();
    // 다른 이용자의 대화방이 걸려 설정을 비워 남기는 캐릭터와 계정과 함께 지워지는 캐릭터
    const kept = await makeCharacter(leaving, [upload(`u/${leaving}/cover.png`)]);
    await db.update(characters).set({ coverImage: upload(`u/${leaving}/thumbnail.webp`) }).where(eq(characters.id, kept));
    await makeRoom(reader, kept);
    const own = await makeCharacter(leaving, [upload(`gen/${leaving}/own.webp`)]);
    const ownRoom = await makeRoom(leaving, own);
    upload(`tts/${ownRoom}/m-hash.mp3`);
    // 목록 API 한 쪽(100개)을 넘는 업로드와 저장 전에 버린 업로드
    for (let i = 0; i < 120; i++) upload(`u/${leaving}/${String(i).padStart(3, "0")}.png`);
    // 운영자가 배너에 쓴 파일은 남긴다.
    await db.insert(banners).values({ title: "배너", imageUrl: upload(`u/${leaving}/banner.png`) });
    const untouched = [upload(`u/${reader}/mine.png`), upload(`gen/${reader}/mine.webp`)];

    const requestedAt = new Date("2026-11-01T00:00:00Z");
    await db.update(user).set({ deletionRequestedAt: requestedAt }).where(eq(user.id, leaving));
    assert.equal(await purgeWithdrawnAccounts(new Date(requestedAt.getTime() + (WITHDRAWAL_GRACE_DAYS + 1) * DAY_MS)), 1);
    assert.deepEqual(await queued(), [`gen/${leaving}/`, `tts/${ownRoom}/`, `u/${leaving}/`]);
    assert.deepEqual((await db.select({ images: characters.images }).from(characters).where(eq(characters.id, kept)))[0].images, []);

    assert.deepEqual(await purgeStorageDeletions(), { removed: 124, kept: 1, failed: 0 });
    assert.deepEqual([...bucket].sort(), [`u/${leaving}/banner.png`, ...untouched.map((u) => u.slice(url("").length))].sort());
    assert.deepEqual(await queued(), []);
  });
});
