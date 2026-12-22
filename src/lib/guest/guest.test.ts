import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { browserEntryPath } from "@/components/auth/auth-entry";
import { db, closeDb, getDb } from "@/db";
import { characters, chatRooms, guestChats, messages, user, userBlocks } from "@/db/schema";
import { COMMUNITY_SOURCES } from "@/lib/community-entry";
import { AD_START, AD_WORK, advertisedScene, communityScene, guestPath, guestResumeId, openings, roomScenario } from "./scenes";
let store: typeof import("./store");
export async function connection() {}

const youtube = { utm_medium: "paid_social", utm_source: "youtube", utm_campaign: "chae_xmas26_shorts", utm_content: "return_dialogue" };
const first = { id: AD_START, title: "원작", firstMessage: "작품 대사", situation: "작품 지문", date: "", location: "", playGuide: "", replySuggestions: [] };
const work = { id: AD_WORK, creatorId: "creator", name: "채성현", visibility: "public", status: "published", reviewStatus: "approved", scenarios: [first] };
const token = randomUUID();
const answer = (i: number) => ({ text: "질문 " + i, answer: "답변 " + i, model: "mock" });

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/navigation" || id === "next/server") return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    store = await import("./store");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  for (const id of ["creator", "reader", "other"]) await db.insert(user).values({ id, name: id, email: id + "@example.invalid" });
});
beforeEach(async () => {
  await db.delete(guestChats);
  await db.delete(userBlocks);
  await db.delete(characters);
  await db.insert(characters).values(work);
});
after(() => closeDb());

test("집행한 다섯 주소만 해당 도입을 고른다. 일반 상세, 다른 작품, 중복 UTM에는 적용하지 않는다", () => {
  assert.equal(advertisedScene(AD_WORK, { ...youtube, gclid: "click" }), "wish");
  for (const [source, campaign, creative] of [
    ["instagram", "areun_ig_dec26", "chae_reel_a"], ["instagram", "areun_ig_dec26", "chae_reel_b"],
    ["tiktok", "xmas26_carousel", "ugc_box_a"], ["tiktok", "xmas26_carousel", "ugc_box_b"],
  ]) assert.equal(advertisedScene(AD_WORK, { ...youtube, utm_source: source, utm_campaign: campaign, utm_content: creative }), "box");
  assert.equal(advertisedScene(randomUUID(), youtube), null);
  for (const q of [{}, { ...youtube, utm_content: ["return_dialogue"] }, { ...youtube, utm_medium: "organic" },
    { ...youtube, scene: AD_START }, { ...youtube, utm_content: "other" }, { ...youtube, tab: "comments" }]) {
    assert.equal(advertisedScene(AD_WORK, q), null);
  }
  assert.equal(roomScenario(work, { scenarioIndex: 0 }), first);
  assert.equal(roomScenario(work, { scenarioIndex: 0, adScene: "box" }).firstMessage, openings.box.firstMessage);
});

test("커뮤니티 글은 등록한 유입 값 하나만 있을 때 열고, 광고 조건과 서로 겹치지 않는다", () => {
  for (const utm_source of COMMUNITY_SOURCES) {
    assert.equal(communityScene(AD_WORK, { utm_source, fbclid: "click" }), "wish");
    assert.equal(advertisedScene(AD_WORK, { utm_source }), null);
    assert.equal(communityScene(randomUUID(), { utm_source }), null);
    for (const extra of [{ utm_medium: "paid_social" }, { utm_medium: "social" }, { utm_campaign: "any" }, { utm_content: "return_dialogue" },
      { utm_term: "any" }, { utm_source: [utm_source, utm_source] }, { scene: AD_START }, { tab: "comments" }]) {
      assert.equal(communityScene(AD_WORK, { utm_source, ...extra }), null, JSON.stringify(extra));
    }
  }
  for (const utm_source of [undefined, "", "dc", "dc_other", "DC_YEO", "dc_yeo ", "toString", "youtube"]) {
    assert.equal(communityScene(AD_WORK, { utm_source }), null, String(utm_source));
  }
  assert.equal(communityScene(AD_WORK, youtube), null);
});

test("다른 브라우저로 이어가기 번호나 쿼리를 전달하지 않는다. 주소만 알아서는 이관할 수 없다", async () => {
  const row = await store.createGuest(token, "wish");
  const path = guestPath(row.id);
  assert.equal(guestResumeId(path), row.id);
  assert.equal(browserEntryPath("login", path), "/login?next=" + encodeURIComponent(path));
  assert.equal(browserEntryPath("signup", path + "&code=private"), "/signup");
  assert.match(store.recoveryCode(row.id, "test"), /^\d{8}$/);
  assert.equal(await store.guestByOwner("other"), undefined);
  assert.deepEqual(await store.enterAdRoom("reader", { id: row.id, token: "other" }), { error: "code" });
  assert.deepEqual(await store.enterAdRoom("reader", { id: row.id }), { error: "code" });
  const result = await store.enterAdRoom("reader", { id: row.id, verifiedCode: true });
  assert.ok("roomId" in result);
  assert.deepEqual(await store.enterAdRoom("other", { id: row.id, token }), { error: "expired" });
});

test("동시 전송 하나만 예약하고, 실패와 타임아웃은 미차감, 늦은 응답과 중복 요청은 무효", async () => {
  const { id } = await store.createGuest(token, "box");
  const request = () => store.reserveTurn(token, id, "box", 0);
  assert.equal((await store.reserveTurn("other", id, "box", 0)).error, "expired");
  const pair = await Promise.all([request(), request()]);
  assert.equal(pair.filter(item => item.error === "busy").length, 1);
  const held = pair.find(item => item.pending)!;
  assert.deepEqual(await store.enterAdRoom("reader", { id, token }), { error: "busy" });
  assert.equal((await store.finishTurn(id, held.pending!))?.turns.length, 0);
  const expired = await request();
  await db.update(guestChats).set({ pendingUntil: new Date(0) });
  const replacement = await request();
  assert.equal(await store.finishTurn(id, expired.pending!, answer(1)), null);
  assert.equal((await store.finishTurn(id, replacement.pending!, answer(1)))?.turns.length, 1);
  assert.equal((await request()).error, "changed");
  assert.equal((await store.reserveTurn(token, id, "wish", 1)).error, "changed");
});

test("5회 제한과 순서를 서버가 보장하고, 신규 회원의 중복 복귀·재진입은 원래 방을 연다", async () => {
  const { id } = await store.createGuest(token, "wish");
  for (let i = 0; i < 5; i++) {
    const held = await store.reserveTurn(token, id, "wish", i);
    assert.ok(held.pending);
    const saved = await store.finishTurn(id, held.pending, answer(i));
    assert.equal(saved?.turns.length, i + 1);
    assert.deepEqual(store.guestView(await store.guestByOwner(token)), saved);
  }
  assert.equal((await store.reserveTurn(token, id, "wish", 5)).error, "limit");
  assert.equal((await store.reserveTurn(token, id, "box", 0)).error, "limit");
  const results = await Promise.all([store.enterAdRoom("reader", { id, token }), store.enterAdRoom("reader", { id, token })]);
  const [room] = await db.select().from(chatRooms);
  assert.equal(room.messageCount, 10);
  assert.equal(room.guestTurns, 5);
  assert.equal(roomScenario(work, room).firstMessage, openings.wish.firstMessage);
  assert.equal(results.filter(r => "first" in r && r.first).length, 1);
  assert.ok(results.every(r => "roomId" in r && r.roomId === room.id));
  assert.deepEqual(await store.enterAdRoom("reader", { scene: "wish" }), { roomId: room.id });
  assert.deepEqual(await store.enterAdRoom("other", { id, token }), { error: "expired" });
  assert.equal(await store.guestByOwner(token), undefined);
  assert.deepEqual((await db.select().from(guestChats))[0].turns, []);
  assert.equal((await db.select().from(chatRooms)).length, 1);
  const history = await db.select().from(messages).orderBy(asc(messages.createdAt));
  assert.deepEqual(history.map(m => m.content), Array.from({ length: 5 }, (_, i) => [answer(i).text, answer(i).answer]).flat());
  assert.ok(history.every(m => m.readerSubmit === null));
  assert.ok(history.every(m => !m.cost && !m.paidCost && m.createdAt >= room.createdAt));
});

test("기존 회원의 다른 방에 합치지 않으며 숨김, 성인 전환, 차단, 만료를 다시 확인한다", async () => {
  const { id } = await store.createGuest(token, "box");
  const old = await db.insert(chatRooms).values({ userId: "reader", characterId: AD_WORK }).returning();
  const held = await store.reserveTurn(token, id, "box", 0);
  await db.update(characters).set({ isAdult: true });
  assert.equal(await store.finishTurn(id, held.pending!, answer(0)), null);
  await store.finishTurn(id, held.pending!);
  for (const changed of [{ isAdult: true }, { isAdult: false, moderation: "hidden" }, { moderation: "ok", visibility: "link" },
    { visibility: "public", reviewStatus: "pending" }, { reviewStatus: "approved", scenarios: [] }]) {
    await db.update(characters).set(changed);
    assert.deepEqual(await store.enterAdRoom("reader", { id, token }), { error: "blocked" });
  }
  await db.update(characters).set({ scenarios: [first] });
  await db.insert(userBlocks).values({ blockerId: "creator", blockedId: "reader" });
  assert.deepEqual(await store.enterAdRoom("reader", { id, token }), { error: "blocked" });
  await db.delete(userBlocks);
  const existing = await store.enterAdRoom("reader", { scene: "box" });
  assert.ok("roomId" in existing && existing.roomId !== old[0].id);
  await db.update(guestChats).set({ expiresAt: new Date(0) }).where(eq(guestChats.id, id));
  assert.equal(await store.guestByOwner(token), undefined);
  assert.deepEqual(await store.enterAdRoom("reader", { id, token }), { error: "expired" });
});
