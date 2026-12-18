import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "@/db";
import { characters, comments, deliveries, follows, mobileAccounts, pushFollows, user, userBlocks } from "@/db/schema";
import { handleCommunity } from "./community";
import { setBlock } from "./blocks";
import { reviewWork, submitWork } from "./works";

const client = new PGlite();
const local = drizzle(client);
const db = local as unknown as Database;

before(async () => {
  await migrate(local, { migrationsFolder: "./drizzle" });
  await db.insert(user).values(
    ["reader", "maker", "third", "minor", "unknown"].map((id) => ({
      id,
      name: "비공개 프로필 표식",
      email: id + "@example.invalid",
    })),
  );
  await db.insert(mobileAccounts).values([
    { userId: "reader", ageBand: "15_18", ageSource: "declared", checkedAt: new Date() },
    { userId: "minor", ageBand: "under15", ageSource: "verified", checkedAt: new Date() },
  ]);
});
after(() => client.close());

async function seed() {
  const [work] = await db
    .insert(characters)
    .values({ creatorId: "maker", name: "책방", status: "published", visibility: "public", reviewStatus: "approved" })
    .returning();
  const version = await submitWork(db, "maker", work.id);
  assert.ok(await reviewWork(db, version.id, "approved"));
  return work.id;
}

async function call(
  work: string,
  method = "GET",
  body?: unknown,
  opts: {
    member?: string | null;
    key?: string;
    status?: number;
  } = {},
) {
  const path = "/works/" + work + (/GET|POST/.test(method) ? "/comments" : "/follow");
  const request = new Request("http://127.0.0.1:3817" + path, {
    method,
    headers: { "content-type": "application/json", "idempotency-key": opts.key ?? randomUUID() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await handleCommunity(request, path, db, {
    userId: opts.member === undefined ? "reader" : opts.member,
    scope: opts.member === null ? "guest" : "member",
  });
  assert.ok(result);
  const json = await result.json();
  assert.equal(result.status, opts.status ?? 200, path + " " + JSON.stringify(json.error));
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  return json.data ?? json.error;
}

test("댓글 원문과 답글의 ID를 웹과 공유하고, 중복·수정·삭제 후 재전송을 구분한다", async () => {
  const work = await seed();
  const key = randomUUID();
  const draft = { content: "기억에 남는 장면이에요.", version: 1 };
  const [one, two] = await Promise.all([call(work, "POST", draft, { key }), call(work, "POST", draft, { key })]);
  assert.equal(one.id, two.id);
  assert.notEqual(one.duplicate, two.duplicate);
  const [stored] = await db.select().from(comments).where(eq(comments.id, one.id));
  assert.deepEqual([stored.userId, stored.characterId, stored.content], ["reader", work, draft.content]);
  const reply = await call(work, "POST", { ...draft, parentId: stored.id });
  const visible = await call(work);
  assert.deepEqual(
    visible.items.map((row: { id: string }) => row.id),
    [one.id, reply.id],
  );
  assert.equal(visible.items[1].parentId, one.id);
  assert.ok(!JSON.stringify(visible).includes("프로필 표식"));
  await call(work, "POST", { ...draft, content: "다른 내용" }, { key, status: 409 });
  await call(work, "POST", { ...draft, parentId: reply.id }, { status: 404 });
  await call(await seed(), "POST", { ...draft, parentId: one.id }, { status: 404 });
  const [updated] = await db.select().from(characters).where(eq(characters.id, work));
  assert.equal(updated.commentCount, 2);
  await db.update(comments).set({ content: "웹에서 수정한 내용" }).where(eq(comments.id, stored.id));
  await call(work, "POST", draft, { key, status: 409 });
  await db.delete(comments).where(eq(comments.id, stored.id));
  await call(work, "POST", draft, { key, status: 409 });
  assert.equal((await call(work)).items.length, 0);
});

test("댓글과 답글은 허용 판정·양방향 차단을 다시 검사하고 숨긴 부모의 ID도 내리지 않는다", async () => {
  const work = await seed();
  const [root] = await db
    .insert(comments)
    .values({
      characterId: work,
      userId: "third",
      content: "웹 댓글",
    })
    .returning();
  await db.insert(comments).values([
    { characterId: work, userId: "maker", parentId: root.id, content: "과거 답글" },
    { characterId: work, userId: "maker", content: "판정 보류" },
    { characterId: work, userId: "maker", content: "금지표식" },
    { characterId: work, userId: "maker", content: "https://example.invalid" },
  ]);
  assert.equal((await call(work)).items.length, 2);
  for (const [blocker, blocked] of [
    ["reader", "third"],
    ["third", "reader"],
  ]) {
    await setBlock(db, blocker, "user", blocked, true);
    const hidden = await call(work);
    assert.deepEqual(hidden.items, []);
    assert.ok(!JSON.stringify(hidden).includes(root.id));
    await call(work, "POST", { content: "답글", version: 1, parentId: root.id }, { status: 404 });
    await setBlock(db, blocker, "user", blocked, false);
  }
  await db.update(comments).set({ content: "판정 보류" }).where(eq(comments.id, root.id));
  assert.deepEqual((await call(work)).items, []);
  for (const content of ["판정 보류", "금지 표식", "www.example.invalid", "<script>"]) {
    await call(work, "POST", { content, version: 1 }, { status: 422 });
  }
});

test("웹 후원 댓글과 답글은 앱에 표시하지 않고 원문과 일반 댓글은 보존한다", async () => {
  const work = await seed();
  const [root] = await db.insert(comments).values({
    characterId: work, userId: "third", content: "감사합니다", donationAmount: 1000,
  }).returning();
  await db.insert(comments).values({ characterId: work, userId: "maker", parentId: root.id, content: "고마워요" });
  const draft = { content: "재미있어요", version: 1 };
  const ordinary = await call(work, "POST", draft);
  const { items } = await call(work);
  assert.equal(items.length, 1);
  assert.equal(items[0].id, ordinary.id);
  assert.ok(!("donationAmount" in items[0]));
  await call(work, "POST", { ...draft, parentId: root.id }, { status: 404 });
  assert.equal(await db.$count(comments, eq(comments.characterId, work)), 3);
});

test("비회원·연령 미달·미확인·작품 변경·차단·성인 전환에서는 댓글을 쓰지 않는다", async () => {
  const work = await seed();
  const draft = { content: "합성 댓글", version: 1 };
  await call(work, "GET", undefined, { member: null, status: 401 });
  for (const member of ["minor", "unknown"]) {
    assert.equal((await call(work, "GET", undefined, { member })).canComment, false);
    await call(work, "POST", draft, { member, status: 403 });
  }
  await call(work, "POST", { ...draft, version: 2 }, { status: 409 });
  await call(work, "POST", draft, { key: "bad", status: 400 });
  await call(work, "POST", { ...draft, userId: "maker" }, { status: 400 });
  await setBlock(db, "reader", "character", work, true);
  await call(work, "GET", undefined, { status: 404 });
  await setBlock(db, "reader", "character", work, false);
  await db.insert(userBlocks).values({ blockerId: "maker", blockedId: "reader" });
  await call(work, "POST", draft, { status: 404 });
  await call(work, "PUT", {}, { status: 404 });
  await setBlock(db, "maker", "user", "reader", false);
  await db.update(characters).set({ isAdult: true }).where(eq(characters.id, work));
  await call(work, "GET", undefined, { status: 404 });
  await call(work, "POST", draft, { status: 404 });
  await call(work, "PUT", {}, { status: 404 });
  assert.equal(await db.$count(comments, eq(comments.characterId, work)), 0);
});

test("팔로우 목표값을 웹과 공유하고 해제하면 선택한 제작자 신작 대기도 함께 취소한다", async () => {
  const work = await seed();
  await call(work, "PUT", {}, { member: "maker", status: 404 });
  await call(work, "PUT", { version: 2 }, { status: 409 });
  await Promise.all([call(work, "PUT", {}), call(work, "PUT", { version: 1 })]);
  assert.equal((await call(work)).following, true);
  assert.equal(await db.$count(follows), 1);
  assert.equal(await db.$count(pushFollows), 0);
  await db.insert(pushFollows).values({ userId: "reader", creatorId: "maker" });
  await db.insert(deliveries).values(
    ["new", "recommend"].map((kind) => ({
      userId: "reader",
      workId: work,
      key: randomUUID(),
      kind,
      due: new Date(),
      expires: new Date(Date.now() + 60_000),
    })),
  );
  await call(work, "DELETE");
  await call(work, "DELETE");
  assert.equal(await db.$count(follows), 0);
  assert.equal(await db.$count(pushFollows), 0);
  assert.equal(await db.$count(deliveries, and(eq(deliveries.kind, "new"), eq(deliveries.state, "cancelled"))), 1);
  assert.equal(await db.$count(deliveries, and(eq(deliveries.kind, "recommend"), eq(deliveries.state, "ready"))), 1);
  assert.equal((await call(work)).following, false);
});

test("신고는 승인된 작품과 보이는 댓글에 묶이고 댓글 작성자를 ID 전달 없이 차단한다", async () => {
  const { reports } = await import("@/db/schema");
  const work = await seed();
  const [row] = await db
    .insert(comments)
    .values({ characterId: work, userId: "third", content: "공개 댓글" })
    .returning();
  const path = "/works/" + work + "/reports";
  async function send(kind: string, content?: string) {
    const result = await handleCommunity(
      new Request("https://example.invalid" + path, {
        method: "POST",
        headers: { "idempotency-key": randomUUID() },
        body: JSON.stringify({ version: 1, kind, reason: "spam", commentId: content ? row.id : undefined, content }),
      }),
      path,
      db,
      { scope: "member", userId: "reader" },
    );
    assert.ok(result);
    return result.status;
  }
  for (const target of ["character", "creator"]) assert.equal(await send(target), 200);
  assert.equal(await send("comment", "이전 작성본"), 409);
  for (const target of ["comment", "comment", "commenter"]) assert.equal(await send(target, row.content), 200);
  assert.equal(await db.$count(reports, eq(reports.reporterId, "reader")), 4);
  assert.equal(await send("block", row.content), 200);
  assert.equal(await send("comment", row.content), 404);
  await setBlock(db, "reader", "user", "third", false);
});
