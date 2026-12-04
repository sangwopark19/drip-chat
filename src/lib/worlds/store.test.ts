import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, notifications, user, worlds } from "@/db/schema";
import { reviewCharacter } from "@/lib/review";
import { loadLinkedWorld, loadPreviewWorld, lockOwnedWorld, ownsWorld } from "./linked";
import { WORLDS_MAX } from "./shared";
import { deleteWorld, getWorld, listWorlds, reviewLinkedWorks, saveWorld } from "./store";

/*
 * 세계관 저장소 테스트: 소유자 확인, 개수 한도, 세계관을 고치거나 지울 때 연결한 공개 작품의 재심사, 삭제 → 연결 해제.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 자동 심사는 모의 모드(VENICE_API_KEY 없음)라 통과한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function makeUser(name = "제작자") {
  const id = nanoid();
  await db.insert(user).values({ id, name, email: `${id}@test.local` });
  return id;
}

type WorkOptions = { status?: string; visibility?: string; reviewStatus?: string; worldId?: string | null };

async function makeWork(creatorId: string, name: string, opts: WorkOptions = {}) {
  const [row] = await db
    .insert(characters)
    .values({
      creatorId,
      name,
      description: "소개",
      systemPrompt: "작품 프롬프트",
      status: opts.status ?? "published",
      visibility: opts.visibility ?? "public",
      reviewStatus: opts.reviewStatus ?? "approved",
      reviewNote: opts.reviewStatus === "rejected" ? "운영자 반려" : "",
      worldId: opts.worldId ?? null,
    })
    .returning({ id: characters.id });
  return row.id;
}

const workOf = async (id: string) => (await db.select().from(characters).where(eq(characters.id, id)))[0];
const worldRow = async (id: string) => (await db.select().from(worlds).where(eq(worlds.id, id)))[0];

const INPUT = {
  name: "아스테리아",
  prompt: "마법이 금지된 대륙.",
  keywordBooks: [{ id: "k1", title: "왕국", keywords: ["왕국"], content: "아스테리아 왕국" }],
};

async function makeWorld(ownerId: string, input: unknown = INPUT) {
  const saved = await saveWorld(ownerId, input);
  assert.ok(saved.ok, saved.ok ? "" : saved.error);
  return saved.data.world;
}

describe("세계관 만들기·읽기", () => {
  test("만든 세계관은 목록과 상세에 나오고, 연결한 작품 수를 센다 (삭제한 작품 제외)", async () => {
    const me = await makeUser();
    const world = await makeWorld(me, { ...INPUT, name: "  아스테리아\n대륙 " });
    assert.equal(world.name, "아스테리아 대륙");
    assert.equal(world.prompt, "마법이 금지된 대륙.");
    assert.deepEqual(world.keywordBooks, INPUT.keywordBooks);
    assert.deepEqual(world.linked, []);
    assert.equal((await worldRow(world.id)).creatorId, me);

    const linked = await makeWork(me, "연결한 작품", { worldId: world.id });
    await makeWork(me, "삭제한 작품", { worldId: world.id, status: "deleted" });
    await makeWork(me, "연결하지 않은 작품");

    const [summary] = await listWorlds(me);
    assert.deepEqual(
      { id: summary.id, name: summary.name, promptLength: summary.promptLength, lorebookCount: summary.lorebookCount, linkedCount: summary.linkedCount },
      { id: world.id, name: "아스테리아 대륙", promptLength: 11, lorebookCount: 1, linkedCount: 1 },
    );
    const detail = await getWorld(world.id, { id: me });
    assert.deepEqual(detail?.linked.map((w) => w.id), [linked]);
  });

  test("입력 검사에 걸리면 저장하지 않고 문제를 돌려준다", async () => {
    const me = await makeUser();
    const saved = await saveWorld(me, { name: "", prompt: "설정", keywordBooks: [] });
    assert.ok(!saved.ok);
    assert.equal(saved.error, "세계관 이름을 입력해 주세요");
    assert.ok(saved.problems?.length);
    assert.deepEqual(await listWorlds(me), []);
  });

  test(`제작자 한 명은 세계관을 ${WORLDS_MAX}개까지 만든다. 고치는 것은 한도와 무관하다`, async () => {
    const me = await makeUser();
    let last = "";
    for (let i = 0; i < WORLDS_MAX; i++) last = (await makeWorld(me, { ...INPUT, name: `세계 ${i}` })).id;
    const over = await saveWorld(me, { ...INPUT, name: "하나 더" });
    assert.ok(!over.ok);
    assert.equal(over.error, `세계관은 ${WORLDS_MAX}개까지 만들 수 있어요`);
    assert.equal((await listWorlds(me)).length, WORLDS_MAX);
    assert.ok((await saveWorld(me, { ...INPUT, name: "고친 이름" }, last)).ok);
    // 다른 제작자의 한도와는 따로 센다.
    assert.ok((await saveWorld(await makeUser(), INPUT)).ok);
  });
});

describe("세계관은 만든 제작자만 다룬다", () => {
  test("다른 사람은 읽지도 고치지도 지우지도 못한다 (있는지도 알려 주지 않는다)", async () => {
    const [owner, other] = [await makeUser(), await makeUser("다른 제작자")];
    const world = await makeWorld(owner);
    const work = await makeWork(owner, "작품", { worldId: world.id });

    assert.equal(await getWorld(world.id, { id: other }), null);
    assert.equal(await getWorld(world.id, { id: other, role: "user" }), null);
    assert.deepEqual(await listWorlds(other), []);

    const edited = await saveWorld(other, { ...INPUT, prompt: "남이 고친 설정" }, world.id);
    assert.deepEqual(edited, { ok: false, error: "세계관을 찾을 수 없어요" });
    const removed = await deleteWorld(other, world.id);
    assert.deepEqual(removed, { ok: false, error: "세계관을 찾을 수 없어요" });

    assert.equal((await worldRow(world.id)).prompt, INPUT.prompt);
    assert.equal((await workOf(work)).worldId, world.id);
    assert.equal((await workOf(work)).reviewStatus, "approved", "남의 시도로 심사 상태가 바뀌지 않는다");
    assert.equal((await listWorlds(other)).length, 0, "남의 세계관 ID로 저장해도 새로 만들어지지 않는다");
  });

  test("관리자는 읽기만 한다 (다른 제작자의 작품을 심사·수정할 때)", async () => {
    const [owner, admin] = [await makeUser(), await makeUser("관리자")];
    const world = await makeWorld(owner);
    assert.equal((await getWorld(world.id, { id: admin, role: "admin" }))?.name, "아스테리아");
    assert.ok(!(await saveWorld(admin, { ...INPUT, prompt: "관리자가 고친 설정" }, world.id)).ok);
    assert.ok(!(await deleteWorld(admin, world.id)).ok);
  });

  test("없는 세계관·모양이 틀린 ID는 찾을 수 없다고 답한다", async () => {
    const me = await makeUser();
    for (const id of ["없음", "00000000-0000-4000-8000-000000000000"]) {
      assert.equal(await getWorld(id, { id: me }), null);
      assert.deepEqual(await saveWorld(me, INPUT, id), { ok: false, error: "세계관을 찾을 수 없어요" });
      assert.deepEqual(await deleteWorld(me, id), { ok: false, error: "세계관을 찾을 수 없어요" });
      assert.equal(await ownsWorld(me, id), false);
    }
    assert.deepEqual(await listWorlds(me), [], "없는 ID로 저장해도 새로 만들어지지 않는다");
  });

  test("작품에는 그 작품 제작자의 세계관만 연결·적용된다", async () => {
    const [owner, other] = [await makeUser(), await makeUser("다른 제작자")];
    const world = await makeWorld(owner);

    assert.equal(await ownsWorld(owner, world.id), true);
    assert.equal(await ownsWorld(other, world.id), false, "저장 액션이 남의 세계관 연결을 막는 기준");

    assert.deepEqual(await loadLinkedWorld({ worldId: world.id, creatorId: owner }), {
      name: "아스테리아",
      prompt: "마법이 금지된 대륙.",
      keywordBooks: [{ id: "k1", title: "왕국", keywords: ["왕국"], content: "아스테리아 왕국" }],
    });
    // 어떤 경로로든 남의 세계관 ID가 작품에 들어가도 채팅에는 쓰지 않는다.
    assert.equal(await loadLinkedWorld({ worldId: world.id, creatorId: other }), null);
    assert.equal(await loadLinkedWorld({ worldId: null, creatorId: owner }), null);
    assert.equal(await loadLinkedWorld({ worldId: "아님", creatorId: owner }), null);

    // 채팅 테스트: 내 세계관만, 관리자는 그 작품 제작자의 세계관도 읽는다.
    assert.equal((await loadPreviewWorld(world.id, { id: owner, role: "user" }))?.name, "아스테리아");
    assert.equal(await loadPreviewWorld(world.id, { id: other, role: "user" }), null);
    assert.equal((await loadPreviewWorld(world.id, { id: other, role: "admin" }))?.name, "아스테리아");
    assert.equal(await loadPreviewWorld(null, { id: owner, role: "user" }), null);
  });
});

/** 세계관 하나에 상태가 다른 작품들을 연결한다 */
async function linkedSet(ownerId: string, worldId: string) {
  return {
    publicWork: await makeWork(ownerId, "공개", { worldId }),
    linkWork: await makeWork(ownerId, "링크 공개", { worldId, visibility: "link" }),
    privateWork: await makeWork(ownerId, "비공개", { worldId, visibility: "private" }),
    draft: await makeWork(ownerId, "임시 저장", { worldId, status: "draft" }),
    rejected: await makeWork(ownerId, "반려", { worldId, reviewStatus: "rejected" }),
    removed: await makeWork(ownerId, "삭제", { worldId, status: "deleted" }),
    unlinked: await makeWork(ownerId, "연결 안 함"),
  };
}

const reviewOf = async (ids: Record<string, string>) =>
  Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([key, id]) => [key, (await workOf(id)).reviewStatus])));

describe("세계관을 고치면 연결한 공개 작품을 다시 심사한다", () => {
  test("내용이 그대로면 아무것도 바꾸지 않는다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const works = await linkedSet(me, world.id);
    const before = await worldRow(world.id);

    // 로어북 ID만 새로 붙은 같은 내용 (다시 불러온 화면에서 그대로 저장)
    const saved = await saveWorld(me, { ...INPUT, keywordBooks: [{ ...INPUT.keywordBooks[0], id: "다른-id" }] }, world.id);
    assert.ok(saved.ok);
    assert.deepEqual(saved.data.reviewIds, []);
    assert.deepEqual(await worldRow(world.id), before, "세계관 행을 다시 쓰지 않는다");
    assert.deepEqual(await reviewOf(works), {
      publicWork: "approved", linkWork: "approved", privateWork: "approved", draft: "approved", rejected: "rejected", removed: "approved", unlinked: "approved",
    });
  });

  test("내용이 바뀌면 공개·링크 공개 작품만 심사 대기로 돌리고, 자동 심사를 통과하면 다시 공개된다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const works = await linkedSet(me, world.id);

    const saved = await saveWorld(me, { ...INPUT, prompt: "마법이 허용된 대륙." }, world.id);
    assert.ok(saved.ok);
    assert.equal(saved.data.world.prompt, "마법이 허용된 대륙.");
    assert.deepEqual([...saved.data.reviewIds].sort(), [works.publicWork, works.linkWork].sort());
    assert.deepEqual(await reviewOf(works), {
      publicWork: "pending", linkWork: "pending", privateWork: "approved", draft: "approved", rejected: "rejected", removed: "approved", unlinked: "approved",
    });
    assert.equal((await workOf(works.rejected)).reviewNote, "운영자 반려", "반려 사유를 지우지 않는다");

    // 응답 뒤(after)에 도는 자동 심사: 세계관 글·로어북까지 본 판정을 그 세계관 그대로일 때만 반영한다.
    await reviewLinkedWorks(saved.data.reviewIds);
    assert.deepEqual(await reviewOf(works), {
      publicWork: "approved", linkWork: "approved", privateWork: "approved", draft: "approved", rejected: "rejected", removed: "approved", unlinked: "approved",
    });
    const notes = await db.select().from(notifications).where(eq(notifications.userId, me));
    assert.equal(notes.filter((n) => n.title === "등록이 승인됐어요").length, 2);
  });

  test("이름이나 로어북만 바꿔도 다시 심사한다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const work = await makeWork(me, "공개", { worldId: world.id });

    const renamed = await saveWorld(me, { ...INPUT, name: "새 이름" }, world.id);
    assert.ok(renamed.ok);
    assert.deepEqual(renamed.data.reviewIds, [work]);
    await reviewLinkedWorks(renamed.data.reviewIds);
    assert.equal((await workOf(work)).reviewStatus, "approved");

    const lore = await saveWorld(
      me,
      { ...INPUT, name: "새 이름", keywordBooks: [...INPUT.keywordBooks, { id: "k2", title: "마탑", keywords: ["마탑"], content: "금지된 마탑" }] },
      world.id,
    );
    assert.ok(lore.ok);
    assert.deepEqual(lore.data.reviewIds, [work]);
    assert.equal((await workOf(work)).reviewStatus, "pending");
  });

  test("자동 심사는 연결한 세계관의 글·로어북을 함께 판정한다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const work = await makeWork(me, "공개", { worldId: world.id, reviewStatus: "pending" });
    const plain = await makeWork(me, "연결 안 함", { reviewStatus: "pending" });
    const seen: unknown[] = [];
    const judge: NonNullable<Parameters<typeof reviewCharacter>[1]>["judge"] = async (target) => {
      seen.push(target.world ?? null);
      return { pass: false, flags: ["hate"], reason: "세계관 설정 확인 필요" };
    };
    assert.equal(await reviewCharacter(work, { judge }), "pending");
    assert.equal(await reviewCharacter(plain, { judge }), "pending");
    assert.deepEqual(seen, [{ name: "아스테리아", prompt: "마법이 금지된 대륙.", keywordBooks: INPUT.keywordBooks }, null]);
    // 의심되면 심사 대기로 두고 사유를 남겨 운영자 심사로 넘긴다 (작품 수정 등록과 같다).
    assert.match((await workOf(work)).reviewNote, /^자동 심사 보류: 혐오·차별·모욕 — 세계관 설정 확인 필요/);
  });

  test("심사하는 동안 세계관을 고치거나 지우면 이전 판정으로 승인하지 않는다", async () => {
    const me = await makeUser();
    const pass = { pass: true, flags: [], reason: "" } as const;

    // 판정하는 사이에 세계관 글이 바뀐다.
    const edited = await makeWorld(me);
    const first = await makeWork(me, "공개 1", { worldId: edited.id, reviewStatus: "pending" });
    const stale = await reviewCharacter(first, {
      judge: async () => {
        await db.update(worlds).set({ prompt: "심사 중에 고친 설정" }).where(eq(worlds.id, edited.id));
        return { ...pass, flags: [] };
      },
    });
    assert.equal(stale, "pending");
    assert.equal((await workOf(first)).reviewStatus, "pending");
    // 바뀐 세계관으로 다시 심사하면 승인된다.
    assert.equal(await reviewCharacter(first), "approved");

    // 판정하는 사이에 세계관이 지워진다(연결이 풀린다).
    const removed = await makeWorld(me, { ...INPUT, name: "지울 세계" });
    const second = await makeWork(me, "공개 2", { worldId: removed.id, reviewStatus: "pending" });
    const gone = await reviewCharacter(second, {
      judge: async () => {
        await db.delete(worlds).where(eq(worlds.id, removed.id));
        return { ...pass, flags: [] };
      },
    });
    assert.equal(gone, "pending");
    assert.equal((await workOf(second)).worldId, null);
    assert.equal(await reviewCharacter(second), "approved");

    // 세계관이 그대로면 판정을 그대로 쓴다 (로어북 jsonb까지 같은지 본다).
    const kept = await makeWorld(me, { ...INPUT, name: "그대로인 세계" });
    const third = await makeWork(me, "공개 3", { worldId: kept.id, reviewStatus: "pending" });
    assert.equal(await reviewCharacter(third, { judge: async () => ({ ...pass, flags: [] }) }), "approved");
  });
});

describe("작품 저장은 연결할 세계관을 잠근다", () => {
  test("내 세계관만 잠기고, 확인한 뒤 지워진 세계관은 연결하지 않는다", async () => {
    const [owner, other] = [await makeUser(), await makeUser("다른 제작자")];
    const world = await makeWorld(owner);

    // 저장 액션은 ownsWorld로 확인한 뒤, 저장 트랜잭션 안에서 다시 잠가 확인한다.
    assert.equal(await ownsWorld(owner, world.id), true);
    assert.equal(await db.transaction((tx) => lockOwnedWorld(tx, owner, world.id)), true);
    assert.equal(await db.transaction((tx) => lockOwnedWorld(tx, other, world.id)), false);
    assert.equal(await db.transaction((tx) => lockOwnedWorld(tx, owner, "아님")), false);

    // 확인과 저장 사이에 세계관이 지워졌다: 외래 키 오류로 끝나지 않고 '세계관을 찾을 수 없어요'로 답할 수 있다.
    assert.ok((await deleteWorld(owner, world.id)).ok);
    assert.equal(await db.transaction((tx) => lockOwnedWorld(tx, owner, world.id)), false);
    await assert.rejects(
      db.insert(characters).values({ creatorId: owner, name: "잠그지 않은 저장", description: "소개", systemPrompt: "프롬프트", worldId: world.id }),
      "잠그지 않고 저장하면 world_id 외래 키 오류가 난다",
    );
  });

  test("잠근 트랜잭션 안에서 세계관을 연결해 저장한다", async () => {
    const owner = await makeUser();
    const world = await makeWorld(owner);
    const id = await db.transaction(async (tx) => {
      assert.equal(await lockOwnedWorld(tx, owner, world.id), true);
      const [row] = await tx
        .insert(characters)
        .values({ creatorId: owner, name: "연결한 작품", description: "소개", systemPrompt: "프롬프트", worldId: world.id })
        .returning({ id: characters.id });
      return row.id;
    });
    assert.equal((await workOf(id)).worldId, world.id);
  });
});

describe("세계관 삭제", () => {
  test("연결한 작품은 연결만 풀리고, 공개 작품은 다시 심사한다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const other = await makeWorld(me, { ...INPUT, name: "다른 세계" });
    const works = await linkedSet(me, world.id);
    const elsewhere = await makeWork(me, "다른 세계의 작품", { worldId: other.id });

    const removed = await deleteWorld(me, world.id);
    assert.ok(removed.ok);
    // 삭제한 작품은 세지 않는다: 공개·링크 공개·비공개·임시 저장·반려 = 5개
    assert.equal(removed.data.unlinked, 5);
    assert.deepEqual([...removed.data.reviewIds].sort(), [works.publicWork, works.linkWork].sort());

    assert.equal(await worldRow(world.id), undefined);
    assert.equal(await getWorld(world.id, { id: me }), null);
    for (const [key, id] of Object.entries(works)) {
      const work = await workOf(id);
      assert.equal(work.worldId, null, `${key}: 연결이 풀린다`);
      assert.equal(work.systemPrompt, "작품 프롬프트", `${key}: 작품 내용은 그대로다`);
    }
    assert.equal(await loadLinkedWorld({ worldId: world.id, creatorId: me }), null);
    assert.deepEqual(await reviewOf(works), {
      publicWork: "pending", linkWork: "pending", privateWork: "approved", draft: "approved", rejected: "rejected", removed: "approved", unlinked: "approved",
    });

    // 다른 세계관과 그 작품은 그대로다.
    assert.equal((await workOf(elsewhere)).worldId, other.id);
    assert.equal((await workOf(elsewhere)).reviewStatus, "approved");
    assert.deepEqual((await listWorlds(me)).map((w) => w.id), [other.id]);

    // 세계관이 빠진 프롬프트로 자동 심사해 다시 공개한다.
    await reviewLinkedWorks(removed.data.reviewIds);
    assert.equal((await workOf(works.publicWork)).reviewStatus, "approved");
    assert.equal((await workOf(works.linkWork)).reviewStatus, "approved");
  });

  test("연결한 작품이 없으면 그냥 지운다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    assert.deepEqual(await deleteWorld(me, world.id), { ok: true, data: { unlinked: 0, reviewIds: [] } });
    assert.deepEqual(await deleteWorld(me, world.id), { ok: false, error: "세계관을 찾을 수 없어요" }, "두 번 지울 수 없다");
  });

  test("제작자 계정이 지워지면 세계관도 함께 지워진다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    await db.delete(user).where(eq(user.id, me));
    assert.equal(await worldRow(world.id), undefined);
  });
});
