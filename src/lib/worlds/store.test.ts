import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, notifications, rateLimits, user, worlds } from "@/db/schema";
import { reviewCharacter } from "@/lib/review";
import { loadLinkedWorld, loadLinkedWorldDraft, loadPreviewWorld, lockOwnedWorld, ownsWorld } from "./linked";
import { WORLD_HOLD_NOTE_PREFIX, WORLDS_MAX } from "./shared";
import { deleteWorld, getWorld, holdWorks, listWorlds, restartWorldReview, saveWorld } from "./store";

/*
 * 세계관 저장소 테스트: 소유자 확인, 개수 한도, 저장할 때의 심사 상태(최신 내용과 승인본), 작품 심사가 보는 세계관, 삭제 → 연결 해제.
 * 세계관 심사 자체(reviewWorld)는 review.test.ts가 본다.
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

type WorkOptions = { status?: string; visibility?: string; reviewStatus?: string; reviewNote?: string; worldId?: string | null };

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
      reviewNote: opts.reviewNote ?? (opts.reviewStatus === "rejected" ? "운영자 반려" : ""),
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
const EDITED = { ...INPUT, prompt: "마법이 허용된 대륙." };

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

const UNTOUCHED = {
  publicWork: "approved", linkWork: "approved", privateWork: "approved", draft: "approved", rejected: "rejected", removed: "approved", unlinked: "approved",
};

const reviewOf = async (ids: Record<string, string>) =>
  Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([key, id]) => [key, (await workOf(id)).reviewStatus])));

describe("세계관을 고치면 최신 내용과 승인본이 갈린다", () => {
  test("새 세계관은 저장한 내용이 바로 승인본이다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const row = await worldRow(world.id);
    assert.equal(world.reviewStatus, "approved");
    assert.equal(world.reviewNote, "");
    assert.deepEqual(row.approved, { name: INPUT.name, prompt: INPUT.prompt, keywordBooks: INPUT.keywordBooks });
    assert.equal((await listWorlds(me))[0].reviewStatus, "approved");
  });

  test("내용이 그대로면 아무것도 바꾸지 않는다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const works = await linkedSet(me, world.id);
    const before = await worldRow(world.id);

    // 로어북 ID만 새로 붙은 같은 내용 (다시 불러온 화면에서 그대로 저장)
    const saved = await saveWorld(me, { ...INPUT, keywordBooks: [{ ...INPUT.keywordBooks[0], id: "다른-id" }] }, world.id);
    assert.ok(saved.ok);
    assert.equal(saved.data.review, false);
    assert.deepEqual(await worldRow(world.id), before, "세계관 행을 다시 쓰지 않는다");
    assert.deepEqual(await reviewOf(works), UNTOUCHED);
  });

  test("공개 작품이 연결돼 있지 않으면 고친 내용이 바로 승인본이 된다 (심사하지 않는다)", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    // 비공개·임시 저장·반려·삭제한 작품은 다른 사람에게 닿지 않는다.
    const privateWork = await makeWork(me, "비공개", { worldId: world.id, visibility: "private" });
    await makeWork(me, "임시 저장", { worldId: world.id, status: "draft" });
    await makeWork(me, "반려", { worldId: world.id, reviewStatus: "rejected" });
    await makeWork(me, "삭제", { worldId: world.id, status: "deleted" });

    const saved = await saveWorld(me, EDITED, world.id);
    assert.ok(saved.ok);
    assert.equal(saved.data.review, false);
    assert.equal(saved.data.world.reviewStatus, "approved");
    assert.equal((await worldRow(world.id)).approved.prompt, "마법이 허용된 대륙.");
    assert.equal((await loadLinkedWorld({ worldId: world.id, creatorId: me }))?.prompt, "마법이 허용된 대륙.");
    assert.equal((await workOf(privateWork)).reviewStatus, "approved");
  });

  test("공개 작품이 연결돼 있으면 고친 내용은 심사 대기가 되고, 승인본과 연결한 작품은 그대로다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const works = await linkedSet(me, world.id);
    const before = await Promise.all(Object.values(works).map(workOf));

    const saved = await saveWorld(me, EDITED, world.id);
    assert.ok(saved.ok);
    assert.equal(saved.data.review, true, "호출한 쪽이 응답 뒤 세계관을 한 번 심사한다");
    assert.equal(saved.data.world.prompt, "마법이 허용된 대륙.", "편집 화면은 고친 내용을 본다");
    assert.equal(saved.data.world.reviewStatus, "pending");
    assert.equal((await listWorlds(me))[0].reviewStatus, "pending");

    const row = await worldRow(world.id);
    assert.equal(row.prompt, "마법이 허용된 대륙.");
    assert.equal(row.approved.prompt, "마법이 금지된 대륙.", "승인본은 심사를 통과할 때까지 그대로다");
    // 본 채팅·작품 심사는 승인본을, 제작자의 채팅 테스트·내려받기는 고친 내용을 쓴다.
    assert.equal((await loadLinkedWorld({ worldId: world.id, creatorId: me }))?.prompt, "마법이 금지된 대륙.");
    assert.equal((await loadLinkedWorldDraft({ worldId: world.id, creatorId: me }))?.prompt, "마법이 허용된 대륙.");
    assert.equal((await loadPreviewWorld(world.id, { id: me, role: "user" }))?.prompt, "마법이 허용된 대륙.");

    // 연결한 작품은 심사 상태도 수정 시각도 그대로다 (숨기지 않는다).
    assert.deepEqual(await reviewOf(works), UNTOUCHED);
    assert.deepEqual(await Promise.all(Object.values(works).map(workOf)), before);
  });

  test("이름이나 로어북만 바꿔도 심사 대기가 되고, 승인본으로 되돌리면 심사 없이 바로 반영된다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const work = await makeWork(me, "공개", { worldId: world.id });

    const renamed = await saveWorld(me, { ...INPUT, name: "새 이름" }, world.id);
    assert.ok(renamed.ok);
    assert.equal(renamed.data.review, true);
    assert.equal((await loadLinkedWorld({ worldId: world.id, creatorId: me }))?.name, "아스테리아");

    const lore = await saveWorld(
      me,
      { ...INPUT, keywordBooks: [...INPUT.keywordBooks, { id: "k2", title: "마탑", keywords: ["마탑"], content: "금지된 마탑" }] },
      world.id,
    );
    assert.ok(lore.ok);
    assert.equal(lore.data.review, true);
    assert.equal((await loadLinkedWorld({ worldId: world.id, creatorId: me }))?.keywordBooks.length, 1);

    const reverted = await saveWorld(me, INPUT, world.id);
    assert.ok(reverted.ok);
    assert.equal(reverted.data.review, false);
    assert.equal(reverted.data.world.reviewStatus, "approved");
    assert.equal((await workOf(work)).reviewStatus, "approved");
  });

  test("다시 심사 요청은 심사 대기 중인 내 세계관에만 받는다", async () => {
    const [me, other] = [await makeUser(), await makeUser("다른 제작자")];
    const world = await makeWorld(me);
    await makeWork(me, "공개", { worldId: world.id });
    assert.deepEqual(await restartWorldReview(me, world.id), { ok: true, data: { pending: false } });
    assert.ok((await saveWorld(me, EDITED, world.id)).ok);
    assert.deepEqual(await restartWorldReview(me, world.id), { ok: true, data: { pending: true } });
    assert.deepEqual(await restartWorldReview(other, world.id), { ok: false, error: "세계관을 찾을 수 없어요" });
    assert.deepEqual(await restartWorldReview(me, "없음"), { ok: false, error: "세계관을 찾을 수 없어요" });
  });
});

describe("작품 심사는 연결한 세계관의 승인본을 함께 본다", () => {
  type Judge = NonNullable<NonNullable<Parameters<typeof reviewCharacter>[1]>["judge"]>;
  const pass = { pass: true, flags: [], reason: "" } as const;
  const reviewUses = async (userId: string) =>
    (await db.select().from(rateLimits).where(eq(rateLimits.key, `feature:review:${userId}`)))[0]?.count ?? 0;

  test("자동 심사는 연결한 세계관의 글·로어북을 함께 판정한다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const work = await makeWork(me, "공개", { worldId: world.id, reviewStatus: "pending" });
    const plain = await makeWork(me, "연결 안 함", { reviewStatus: "pending" });
    const seen: unknown[] = [];
    const judge: Judge = async (target) => {
      seen.push(target.world ?? null);
      return { pass: false, flags: ["hate"], reason: "세계관 설정 확인 필요" };
    };
    assert.equal(await reviewCharacter(work, { judge }), "pending");
    assert.equal(await reviewCharacter(plain, { judge }), "pending");
    assert.deepEqual(seen, [{ name: "아스테리아", prompt: "마법이 금지된 대륙.", keywordBooks: INPUT.keywordBooks }, null]);
    // 의심되면 심사 대기로 두고 사유를 남겨 운영자 심사로 넘긴다 (작품 수정 등록과 같다).
    assert.match((await workOf(work)).reviewNote, /^자동 심사 보류: 혐오·차별·모욕 — 세계관 설정 확인 필요/);
  });

  test("세계관에 심사 전인 수정이 있으면 독자 대화에 쓰이는 승인본으로 심사한다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    await makeWork(me, "이미 공개한 작품", { worldId: world.id });
    assert.ok((await saveWorld(me, EDITED, world.id)).ok);

    const work = await makeWork(me, "새로 등록한 작품", { worldId: world.id, reviewStatus: "pending" });
    const seen: (string | undefined)[] = [];
    const status = await reviewCharacter(work, {
      judge: async (target) => {
        seen.push(target.world?.prompt);
        return { ...pass, flags: [] };
      },
    });
    assert.equal(status, "approved");
    assert.deepEqual(seen, ["마법이 금지된 대륙."]);
  });

  test("심사하는 동안 세계관 승인본이 바뀌거나 세계관이 지워지면 새 내용으로 한 번 더 심사한다 (한도는 한 번만 쓴다)", async () => {
    const me = await makeUser();

    // 판정하는 사이에 세계관 수정이 심사를 통과해 승인본이 바뀐다. 세계관 심사는 연결한 작품을 다시 심사 대기로 돌리지 않으므로 여기서 이어 심사한다.
    const edited = await makeWorld(me);
    const first = await makeWork(me, "공개 1", { worldId: edited.id, reviewStatus: "pending" });
    const next = { name: "아스테리아", prompt: "심사 중에 승인된 설정", keywordBooks: [] };
    const seen: (string | undefined)[] = [];
    const swapped = await reviewCharacter(first, {
      judge: async (target) => {
        seen.push(target.world?.prompt);
        if (seen.length === 1) await db.update(worlds).set({ ...next, approved: next }).where(eq(worlds.id, edited.id));
        return { ...pass, flags: [] };
      },
    });
    assert.equal(swapped, "approved");
    assert.deepEqual(seen, ["마법이 금지된 대륙.", "심사 중에 승인된 설정"], "이전 승인본을 본 판정은 버린다");
    assert.equal(await reviewUses(me), 1);

    // 판정하는 사이에 세계관이 지워진다(연결이 풀린다). 세계관 없는 작품으로 다시 심사한다.
    const removed = await makeWorld(me, { ...INPUT, name: "지울 세계" });
    const second = await makeWork(me, "공개 2", { worldId: removed.id, reviewStatus: "pending" });
    const worldsSeen: (string | null)[] = [];
    const gone = await reviewCharacter(second, {
      judge: async (target) => {
        worldsSeen.push(target.world?.name ?? null);
        await db.delete(worlds).where(eq(worlds.id, removed.id));
        return { ...pass, flags: [] };
      },
    });
    assert.equal(gone, "approved");
    assert.deepEqual(worldsSeen, ["지울 세계", null]);
    assert.equal((await workOf(second)).worldId, null);
    assert.equal(await reviewUses(me), 2);

    // 심사 전인 수정(최신 내용)만 바뀐 것은 판정에 영향이 없다: 승인본이 그대로면 판정을 그대로 쓴다 (로어북 jsonb까지 같은지 본다).
    const kept = await makeWorld(me, { ...INPUT, name: "그대로인 세계" });
    const third = await makeWork(me, "공개 3", { worldId: kept.id, reviewStatus: "pending" });
    let calls = 0;
    const same = await reviewCharacter(third, {
      judge: async () => {
        calls++;
        await db.update(worlds).set({ prompt: "심사 전인 수정" }).where(eq(worlds.id, kept.id));
        return { ...pass, flags: [] };
      },
    });
    assert.equal(same, "approved");
    assert.equal(calls, 1);

    // 의심 판정도 같다: 승인본이 바뀌었으면 사유를 남기지 않고 새 승인본으로 다시 본다.
    const flagged = await makeWorld(me, { ...INPUT, name: "의심받은 세계" });
    const fourth = await makeWork(me, "공개 4", { worldId: flagged.id, reviewStatus: "pending" });
    let round = 0;
    const cleared = await reviewCharacter(fourth, {
      judge: async () => {
        if (round++ > 0) return { ...pass, flags: [] };
        await db.update(worlds).set({ ...next, approved: next }).where(eq(worlds.id, flagged.id));
        return { pass: false, flags: ["hate"], reason: "이전 세계관 설정" };
      },
    });
    assert.equal(cleared, "approved");
    assert.equal((await workOf(fourth)).reviewNote, "");
  });

  test("심사하는 동안 작품을 다시 등록했으면 이전 판정을 쓰지 않고, 그 등록의 심사에 맡긴다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const work = await makeWork(me, "공개", { worldId: world.id, reviewStatus: "pending" });
    let calls = 0;
    const status = await reviewCharacter(work, {
      judge: async () => {
        calls++;
        await db.update(characters).set({ systemPrompt: "심사 중에 고친 프롬프트" }).where(eq(characters.id, work));
        return { ...pass, flags: [] };
      },
    });
    assert.equal(status, "pending");
    assert.equal(calls, 1, "세계관이 그대로면 다시 판정하지 않는다");
    assert.equal((await workOf(work)).reviewStatus, "pending");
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
  test("연결한 작품은 연결만 풀리고 심사 상태는 그대로다 (작품을 다시 심사하지 않는다)", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const other = await makeWorld(me, { ...INPUT, name: "다른 세계" });
    const works = await linkedSet(me, world.id);
    const elsewhere = await makeWork(me, "다른 세계의 작품", { worldId: other.id });

    const removed = await deleteWorld(me, world.id);
    // 삭제한 작품은 세지 않는다: 공개·링크 공개·비공개·임시 저장·반려 = 5개
    assert.deepEqual(removed, { ok: true, data: { unlinked: 5 } });

    assert.equal(await worldRow(world.id), undefined);
    assert.equal(await getWorld(world.id, { id: me }), null);
    for (const [key, id] of Object.entries(works)) {
      const work = await workOf(id);
      assert.equal(work.worldId, null, `${key}: 연결이 풀린다`);
      assert.equal(work.systemPrompt, "작품 프롬프트", `${key}: 작품 내용은 그대로다`);
    }
    assert.equal(await loadLinkedWorld({ worldId: world.id, creatorId: me }), null);
    assert.deepEqual(await reviewOf(works), UNTOUCHED);
    assert.equal((await db.select().from(notifications).where(eq(notifications.userId, me))).length, 0);

    // 다른 세계관과 그 작품은 그대로다.
    assert.equal((await workOf(elsewhere)).worldId, other.id);
    assert.equal((await workOf(elsewhere)).reviewStatus, "approved");
    assert.deepEqual((await listWorlds(me)).map((w) => w.id), [other.id]);
  });

  test("이 세계관의 수정 반려로 운영자 확인을 기다리던 작품은 다시 공개된다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    const held = await makeWork(me, "세계관 반려로 대기", { worldId: world.id });
    const own = await makeWork(me, "작품 심사로 대기", { worldId: world.id, reviewStatus: "pending", reviewNote: "자동 심사 보류: 정책 확인 필요" });
    assert.equal(await holdWorks(db, world.id, `${WORLD_HOLD_NOTE_PREFIX} '아스테리아' — 정책 확인 필요`), 1);
    assert.equal((await workOf(held)).reviewStatus, "pending");

    assert.ok((await deleteWorld(me, world.id)).ok);
    assert.equal((await workOf(held)).reviewStatus, "approved");
    assert.equal((await workOf(held)).reviewNote, "");
    assert.equal((await workOf(own)).reviewStatus, "pending", "작품 자체의 심사로 대기 중인 작품은 그대로다");
    assert.equal((await workOf(own)).reviewNote, "자동 심사 보류: 정책 확인 필요");
  });

  test("연결한 작품이 없으면 그냥 지운다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    assert.deepEqual(await deleteWorld(me, world.id), { ok: true, data: { unlinked: 0 } });
    assert.deepEqual(await deleteWorld(me, world.id), { ok: false, error: "세계관을 찾을 수 없어요" }, "두 번 지울 수 없다");
  });

  test("제작자 계정이 지워지면 세계관도 함께 지워진다", async () => {
    const me = await makeUser();
    const world = await makeWorld(me);
    await db.delete(user).where(eq(user.id, me));
    assert.equal(await worldRow(world.id), undefined);
  });
});
