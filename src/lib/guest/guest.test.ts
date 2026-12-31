import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { browserEntryPath, withGuestPass } from "@/components/auth/auth-entry";
import { db, closeDb, getDb } from "@/db";
import { characters, chatRooms, guestChats, messages, roomClassifications, user, userBlocks } from "@/db/schema";
import { COMMUNITY_SOURCES } from "@/lib/community-entry";
import { CONTINUE_STORY_TURN } from "@/lib/chat/memory-text";
import { AD_START, AD_WORK, GUEST_CONTINUE, advertisedScene, chosenScene, communityScene, guestEligible, guestPath, guestResumeId, guestScenario, openings, roomScenario, trialPath } from "./scenes";
import { GUEST_PASS_FORMAT, GUEST_PASS_TTL } from "./pass";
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

const scene = { ...first, id: "scene-a", title: "첫 만남", firstMessage: "@서윤@ \"왔어?\"" };
/** 광고하지 않는 전체 공개 작품 */
async function publish(name: string, change: object = {}) {
  const [row] = await db.insert(characters).values({ ...work, id: randomUUID(), name, scenarios: [scene, { ...scene, id: "scene-b" }], ...change }).returning();
  return row;
}
async function talk(workId: string, turns: number, owner = token) {
  const { id } = await store.createGuest(owner, workId, scene.id);
  for (let i = 0; i < turns; i++) {
    const hold = await store.reserveTurn(owner, { id, work: workId, scene: scene.id }, i);
    assert.ok(hold.pending, hold.error);
    assert.ok(await store.finishTurn(id, hold.pending, { ...answer(i), answer: name(workId, i) }));
  }
  return id;
}
const name = (workId: string, i: number) => `*고개를 든다.* \uE000서윤\uE001 "${workId.slice(0, 4)} ${i}"`;

test("전체 이용가 공개 작품만 고른 장면으로 체험을 연다", () => {
  const open = { ...work, id: randomUUID(), moderation: "ok", isAdult: false, scenarios: [scene] };
  assert.equal(guestEligible(open), true);
  for (const change of [{ isAdult: true }, { visibility: "link" }, { visibility: "private" }, { status: "draft" }, { reviewStatus: "pending" }, { moderation: "hidden" }, { scenarios: [] }]) {
    assert.equal(guestEligible({ ...open, ...change }), false, JSON.stringify(change));
  }
  const query = Object.fromEntries(new URL(trialPath(open.id, scene.id), "https://areun.ai").searchParams);
  assert.equal(chosenScene(open, query), scene.id);
  for (const change of [{ trial: undefined }, { trial: "0" }, { scene: "gone" }, { scene: undefined }, { scene: [scene.id, scene.id] }, { scene: "wish" }]) {
    assert.equal(chosenScene(open, { ...query, ...change }), null, JSON.stringify(change));
  }
  // 광고 도입은 광고한 작품에만 쓰고, 그 작품도 주소에 도입 이름을 적어 열 수는 없다.
  assert.equal(guestScenario(open, "wish"), null);
  assert.equal(guestScenario(work, "wish")?.firstMessage, openings.wish.firstMessage);
  assert.equal(chosenScene(work, { trial: "1", scene: "wish" }), null);
  assert.equal(chosenScene(work, { trial: "1", scene: AD_START }), AD_START);
});

test("무료 답변 5회는 작품을 옮겨도 이어서 세고, 답변은 한 번에 하나만 만든다", async () => {
  const [a, b] = [await publish("가"), await publish("나")];
  const first = await talk(a.id, 3);
  assert.deepEqual(await store.guestState(token, b.id), { view: null, left: 2, busy: false });
  const second = await store.createGuest(token, b.id, scene.id);
  assert.equal(second.left, 2);
  const send = (id: string, work: string, expected: number) => store.reserveTurn(token, { id, work, scene: scene.id }, expected);
  const pair = await Promise.all([send(first, a.id, 3), send(second.id, b.id, 0)]);
  assert.deepEqual(pair.map(r => r.error).filter(Boolean), ["busy"]);
  const index = pair.findIndex(r => r.pending);
  await store.finishTurn(index ? second.id : first, pair[index].pending!);
  // 다른 작품의 번호로는 보낼 수 없다.
  assert.equal((await send(first, b.id, 3)).error, "expired");
  for (let i = 0; i < 2; i++) {
    const hold = await send(second.id, b.id, i);
    assert.equal((await store.finishTurn(second.id, hold.pending!, answer(i)))?.left, 1 - i);
  }
  assert.equal((await send(second.id, b.id, 2)).error, "limit");
  assert.equal((await send(first, a.id, 3)).error, "limit");
  assert.equal((await store.guestState(token, a.id)).view?.left, 0);
  assert.equal((await store.guestState("other", a.id)).left, 5);
  // 홈에는 가장 최근 체험의 작품과 이어 갈 주소만 주고, 공개를 멈춘 작품은 건너뛴다.
  assert.deepEqual(await store.guestResume(token), { path: trialPath(b.id, scene.id), save: guestPath(second.id), name: "나", imageUrl: null, left: 0 });
  await db.update(characters).set({ visibility: "private" }).where(eq(characters.id, b.id));
  assert.equal((await store.guestResume(token))?.name, "가");
  assert.equal(await store.guestResume("other"), null);
  assert.equal(await store.guestResume(undefined), null);
});

test("만료된 대화는 횟수에서 빠지고 같은 작품을 다시 시작할 수 있다", async () => {
  const a = await publish("가");
  const old = await talk(a.id, 5);
  await db.update(guestChats).set({ expiresAt: new Date(0) });
  assert.deepEqual(await store.guestState(token, a.id), { view: null, left: 5, busy: false });
  const again = await store.createGuest(token, a.id, "scene-b");
  assert.notEqual(again.id, old);
  assert.deepEqual([again.left, again.scene, again.turns], [5, "scene-b", []]);
  // 두 탭이 동시에 시작해도 대화는 하나다.
  assert.equal((await store.createGuest(token, a.id, scene.id)).id, again.id);
});

test("이전 코드로 되돌려도 광고 체험을 새로 시작하고, 다시 올리면 횟수를 합쳐 센다", async () => {
  // 이전 코드는 쿠키 해시와 같은 owner_hash 한 행만 찾고, 광고 도입이 아닌 장면은 읽지 못한다.
  const previous = () => db.select().from(guestChats).where(eq(guestChats.ownerHash, store.digest(token)));
  const other = await publish("가");
  await talk(other.id, 1);
  const { id } = await store.createGuest(token, AD_WORK, AD_START);
  const hold = await store.reserveTurn(token, { id, work: AD_WORK, scene: AD_START }, 0);
  await store.finishTurn(id, hold.pending!, answer(0));
  assert.deepEqual(await previous(), []);

  // 이전 코드가 작품을 적지 않고 만든 광고 체험
  const [old] = await db.insert(guestChats).values({ ownerHash: store.digest(token), scene: "wish", turns: [answer(0), answer(1)], expiresAt: new Date(Date.now() + 60_000) }).returning();
  assert.deepEqual((await previous()).map(r => r.id), [old.id]);
  const { view, left } = await store.guestState(token, AD_WORK);
  assert.deepEqual([view?.id, view?.scene, left], [old.id, "wish", 1]);
  assert.equal((await store.moveOtherTrials("reader", { token })).length, 3);
});

test("같은 작품의 대화를 다른 탭에서 먼저 시작했으면 빈 체험에 새 대화를 만들지 않는다", async () => {
  const ad = await store.createGuest(token, AD_WORK, "wish");
  const start = await store.createGuest(token, AD_WORK, AD_START);
  assert.notEqual(ad.id, start.id);
  const hold = await store.reserveTurn(token, { id: start.id, work: AD_WORK, scene: AD_START }, 0);
  await store.finishTurn(start.id, hold.pending!, answer(0));
  assert.equal((await store.reserveTurn(token, { id: ad.id, work: AD_WORK, scene: "wish" }, 0)).error, "changed");
  // 일반 장면을 광고 체험의 번호로 보내 이전 코드가 읽는 행에 섞을 수도 없다.
  await db.update(guestChats).set({ turns: [] });
  assert.equal((await store.reserveTurn(token, { id: ad.id, work: AD_WORK, scene: AD_START }, 0)).error, "changed");
  assert.equal((await store.guestState(token, AD_WORK)).view, null);
});

test("가입하면 시작한 장면의 방으로 옮기고, 다른 작품의 대화도 함께 저장한다", async () => {
  const image = { id: "i1", url: "/files/secret.webp", emotion: "비밀", hidden: true, code: "secret" };
  const a = await publish("가", { images: [image], scenarios: [scene, { ...scene, id: "scene-b", firstMessage: "img:secret" }] });
  const [b, closed, empty] = [await publish("나"), await publish("다"), await publish("라")];
  const { id } = await store.createGuest(token, a.id, "scene-b");
  const hold = await store.reserveTurn(token, { id, work: a.id, scene: "scene-b" }, 0);
  await store.finishTurn(id, hold.pending!, { ...answer(0), answer: name(a.id, 0) });
  await talk(b.id, 2);
  const kept = await talk(closed.id, 1);
  await store.createGuest(token, empty.id, scene.id);
  await db.update(characters).set({ visibility: "private" }).where(eq(characters.id, closed.id));

  const result = await store.enterTrialRoom("reader", { id, token });
  assert.ok("roomId" in result && result.first);
  const moved = await store.moveOtherTrials("reader", { id });
  assert.equal(moved.length, 1);
  assert.deepEqual(await store.moveOtherTrials("reader", { token }), []);
  const rooms = await db.select().from(chatRooms).orderBy(asc(chatRooms.createdAt));
  assert.deepEqual(rooms.map(r => [r.characterId, r.scenarioIndex, r.messageCount, r.adScene, r.guestTurns]), [[a.id, 1, 2, null, 1], [b.id, 0, 4, null, 2]]);
  // 첫 대사가 보여 주는 비공개 그림은 회원이 새로 연 방처럼 처음부터 풀린다.
  assert.deepEqual(rooms.map(r => r.unlockedImages), [["i1"], []]);
  const [reply] = await db.select().from(messages).where(eq(messages.modelId, "mock")).orderBy(asc(messages.createdAt));
  assert.equal(reply.content, `*고개를 든다.* @서윤@ "${a.id.slice(0, 4)} 0"`);
  // 공개를 멈춘 작품의 대화는 옮기지 않고 만료를 기다린다.
  assert.equal((await db.select().from(guestChats).where(eq(guestChats.id, kept)))[0].turns.length, 1);
  assert.equal((await store.guestState(token, a.id)).view, null);
});

test("성인 인증을 안내한 답변은 새로고침하거나 가입한 뒤에도 남고, 그 대화는 앱에서 열지 않는다", async () => {
  const [plain, hot] = [await publish("가"), await publish("나")];
  await talk(plain.id, 2);
  const id = await talk(hot.id, 1);
  const hold = await store.reserveTurn(token, { id, work: hot.id, scene: scene.id }, 1);
  const saved = await store.finishTurn(id, hold.pending!, { ...answer(1), adult: true });
  assert.deepEqual(saved?.turns.map(turn => turn.adult), [undefined, true]);
  assert.deepEqual((await store.guestState(token, hot.id)).view?.turns, saved?.turns);
  const entered = await store.enterTrialRoom("reader", { id, token });
  assert.ok("roomId" in entered);
  const [other] = await store.moveOtherTrials("reader", { token });
  const rooms = await db.select().from(roomClassifications);
  assert.deepEqual([entered.roomId, other.roomId].map(room => rooms.find(r => r.roomId === room)?.adultSeen), [true, false]);
  const moved = await db.select().from(messages).where(eq(messages.roomId, entered.roomId)).orderBy(asc(messages.createdAt));
  assert.deepEqual(moved.map(m => m.content), ["질문 0", saved!.turns[0].answer.replace(/[\uE000\uE001]/g, "@"), "질문 1", "답변 1"]);
});

test("같은 말을 다시 보내도 한 회차의 답변은 하나만 저장하고 무료 횟수는 한 번만 준다", async () => {
  const [a, b] = [await publish("가"), await publish("나")];
  const id = await talk(a.id, 1);
  const send = (expected: number) => store.reserveTurn(token, { id, work: a.id, scene: scene.id }, expected);
  const state = () => store.guestState(token, a.id);
  // 답변을 쓰는 동안 다시 보낸 말은 받지 않는다. 조회는 쓰는 중이라고만 알리고 횟수는 그대로다.
  const hold = await send(1);
  assert.equal((await send(1)).error, "busy");
  assert.deepEqual([(await state()).busy, (await state()).left, (await state()).view?.turns.length], [true, 4, 1]);
  // 쓰는 중이라는 표시는 그 작품에만 낸다.
  assert.equal((await store.guestState(token, b.id)).busy, false);
  // 답변을 저장한 뒤에 같은 회차로 다시 보내면 받지 않는다. 화면은 저장된 답변을 조회해서 보여 준다.
  assert.equal((await store.finishTurn(id, hold.pending!, answer(1)))?.left, 3);
  assert.equal((await send(1)).error, "changed");
  assert.deepEqual([(await state()).busy, (await state()).left, (await state()).view?.turns.length], [false, 3, 2]);
  // 답변을 만들지 못해 예약만 풀면 횟수를 쓰지 않고, 같은 말을 다시 보낼 수 있다.
  const failed = await send(2);
  assert.equal(await store.finishTurn(id, failed.pending!).then(view => view?.left), 3);
  const again = await send(2);
  assert.ok(again.pending);
  // 먼저 풀린 요청의 늦은 답변은 저장하지 않는다.
  assert.equal(await store.finishTurn(id, failed.pending!, answer(2)), null);
  assert.equal((await store.finishTurn(id, again.pending!, answer(2)))?.left, 2);
  assert.equal((await state()).view?.turns.length, 3);
});

test("고를 답장은 마지막 답변에 한 번만 적고 무료 횟수를 쓰지 않는다", async () => {
  const a = await publish("가");
  const id = await talk(a.id, 2);
  const start = await store.guestState(token, a.id);
  assert.equal(start.view?.next, undefined);
  // 지나간 턴, 아직 없는 턴, 다른 브라우저의 요청은 적지 않는다.
  assert.equal(await store.saveNext(token, id, 1, ["지난 턴"]), false);
  assert.equal(await store.saveNext(token, id, 3, ["없는 턴"]), false);
  assert.equal(await store.saveNext(randomUUID(), id, 2, ["남의 대화"]), false);
  assert.equal(await store.guestTrial(randomUUID(), id), null);
  assert.equal(await store.saveNext(token, id, 2, ["응", "왜?"]), true);
  // 같은 턴에 먼저 적은 목록을 바꾸지 않는다.
  assert.equal(await store.saveNext(token, id, 2, ["다른 답장"]), false);
  const saved = await store.guestState(token, a.id);
  assert.deepEqual(saved.view?.next, ["응", "왜?"]);
  assert.deepEqual([saved.left, saved.view?.turns], [start.left, start.view?.turns]);
  assert.deepEqual((await store.guestTrial(token, id))?.turns.map(turn => turn.next), [undefined, ["응", "왜?"]]);

  // 대화가 이어지면 앞 답변의 목록은 보내지 않는다. 쓸 답장이 없었던 것도 적어 두어 다시 만들지 않는다.
  const hold = await store.reserveTurn(token, { id, work: a.id, scene: scene.id }, 2);
  const view = await store.finishTurn(id, hold.pending!, { ...answer(2), text: GUEST_CONTINUE });
  assert.deepEqual([view?.next, view?.left], [undefined, 2]);
  assert.equal(await store.saveNext(token, id, 3, []), true);
  assert.deepEqual((await store.guestState(token, a.id)).view?.next, []);
});

test("말없이 이어간 턴은 가입한 뒤의 방에 답변만 옮긴다", async () => {
  assert.equal(GUEST_CONTINUE, CONTINUE_STORY_TURN);
  const a = await publish("가");
  const id = await talk(a.id, 1);
  for (const [i, text] of [GUEST_CONTINUE, "질문 2"].entries()) {
    const hold = await store.reserveTurn(token, { id, work: a.id, scene: scene.id }, i + 1);
    await store.finishTurn(id, hold.pending!, { ...answer(i + 1), text });
  }
  assert.equal(await store.saveNext(token, id, 3, ["고를 답장"]), true);
  const result = await store.enterTrialRoom("reader", { id, token });
  assert.ok("roomId" in result && result.first);
  const moved = await db.select().from(messages).where(eq(messages.roomId, result.roomId)).orderBy(asc(messages.createdAt));
  assert.deepEqual(moved.map(m => [m.role, m.content]), [
    ["user", "질문 0"], ["assistant", name(a.id, 0).replace(/[\uE000\uE001]/g, "@")], ["assistant", "답변 1"], ["user", "질문 2"], ["assistant", "답변 2"],
  ]);
  const [room] = await db.select().from(chatRooms).where(eq(chatRooms.id, result.roomId));
  assert.deepEqual([room.messageCount, room.guestTurns, room.lastMessageAt.getTime()], [5, 3, moved[4].createdAt.getTime()]);
});

test("이관하기 전의 번호로 작품과 장면만 알 수 있고 대화 내용은 읽을 수 없다", async () => {
  const a = await publish("가");
  const id = await talk(a.id, 1);
  assert.deepEqual(await store.guestWork(id), { characterId: a.id, scene: scene.id });
  assert.equal(await store.guestWork(randomUUID()), null);
});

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

test("이어받기 표는 발급한 체험에만, 한 시간 안에만 쓸 수 있다", () => {
  const [id, other, now] = [randomUUID(), randomUUID(), 1_800_000_000_500];
  const pass = store.guestPass(id, "secret", now);
  assert.match(pass, GUEST_PASS_FORMAT);
  assert.equal(store.guestPassIssued(id, pass, "secret", now)?.getTime(), 1_800_000_000_000);
  assert.ok(store.guestPassIssued(id, pass, "secret", now + GUEST_PASS_TTL * 1000 - 1000));
  assert.equal(store.guestPassIssued(id, pass, "secret", now + GUEST_PASS_TTL * 1000), null);
  assert.equal(store.guestPassIssued(other, pass, "secret", now), null);
  assert.equal(store.guestPassIssued(id, pass, "other", now), null);
  // 만료 시각만 늘리면 서명이 맞지 않는다.
  const [expires, signature] = pass.split(".");
  assert.equal(store.guestPassIssued(id, (parseInt(expires, 36) + 3600).toString(36) + "." + signature, "secret", now), null);
  for (const bad of [undefined, "", "x", expires, "." + signature, pass + "a", pass + "\n", store.recoveryCode(id, "secret")])
    assert.equal(store.guestPassIssued(id, bad, "secret", now), null, String(bad));
});

test("다른 브라우저로 여는 주소에는 비회원 대화일 때만 이어받기 표를 붙인다", () => {
  const id = randomUUID();
  const pass = store.guestPass(id, "secret");
  const url = new URL(withGuestPass(browserEntryPath("signup", guestPath(id)), pass), "https://areun.ai");
  assert.deepEqual(Object.fromEntries(url.searchParams), { next: guestPath(id), pass });
  assert.equal(withGuestPass(browserEntryPath("signup", guestPath(id))), "/signup?next=" + encodeURIComponent(guestPath(id)));
  for (const next of ["/", "/store?tab=rewards", "/chat/guest?resume=x", guestPath(id) + "&a=1"])
    assert.equal(new URL(withGuestPass(browserEntryPath("login", next), pass), "https://areun.ai").searchParams.has("pass"), false, next);
});

test("표 없이 여는 주소에는 이어가기 번호나 쿼리를 전달하지 않는다. 주소만 알아서는 이관할 수 없다", async () => {
  const row = await store.createGuest(token, AD_WORK, "wish");
  const path = guestPath(row.id);
  assert.equal(guestResumeId(path), row.id);
  // 성인 인증으로 이어지는 주소는 가입·로그인과 브라우저 전환을 거쳐도 남는다.
  assert.equal(guestResumeId(guestPath(row.id, true)), row.id);
  assert.equal(browserEntryPath("signup", guestPath(row.id, true)), "/signup?next=" + encodeURIComponent(path + "&adult=1"));
  assert.equal(browserEntryPath("login", path), "/login?next=" + encodeURIComponent(path));
  assert.equal(browserEntryPath("signup", path + "&code=private"), "/signup");
  assert.match(store.recoveryCode(row.id, "test"), /^\d{8}$/);
  assert.deepEqual(await store.guestState("other", AD_WORK), { view: null, left: 5, busy: false });
  assert.equal(await store.ownsGuest("other", row.id), false);
  assert.equal(await store.ownsGuest(token, row.id), true);
  assert.deepEqual(await store.enterTrialRoom("reader", { id: row.id, token: "other" }), { error: "code" });
  assert.deepEqual(await store.enterTrialRoom("reader", { id: row.id }), { error: "code" });
  const result = await store.enterTrialRoom("reader", { id: row.id, verifiedCode: true });
  assert.ok("roomId" in result);
  assert.deepEqual(await store.enterTrialRoom("other", { id: row.id, token }), { error: "expired" });
});

test("동시 전송 하나만 예약하고, 실패와 타임아웃은 미차감, 늦은 응답과 중복 요청은 무효", async () => {
  const { id } = await store.createGuest(token, AD_WORK, "box");
  const request = () => store.reserveTurn(token, { id, work: AD_WORK, scene: "box" }, 0);
  assert.equal((await store.reserveTurn("other", { id, work: AD_WORK, scene: "box" }, 0)).error, "expired");
  const pair = await Promise.all([request(), request()]);
  assert.equal(pair.filter(item => item.error === "busy").length, 1);
  const held = pair.find(item => item.pending)!;
  assert.deepEqual(await store.enterTrialRoom("reader", { id, token }), { error: "busy" });
  assert.equal((await store.finishTurn(id, held.pending!))?.turns.length, 0);
  const expired = await request();
  await db.update(guestChats).set({ pendingUntil: new Date(0) });
  const replacement = await request();
  assert.equal(await store.finishTurn(id, expired.pending!, answer(1)), null);
  assert.equal((await store.finishTurn(id, replacement.pending!, answer(1)))?.turns.length, 1);
  assert.equal((await request()).error, "changed");
  assert.equal((await store.reserveTurn(token, { id, work: AD_WORK, scene: "wish" }, 1)).error, "changed");
});

test("5회 제한과 순서를 서버가 보장하고, 신규 회원의 중복 복귀·재진입은 원래 방을 연다", async () => {
  const { id } = await store.createGuest(token, AD_WORK, "wish");
  for (let i = 0; i < 5; i++) {
    const held = await store.reserveTurn(token, { id, work: AD_WORK, scene: "wish" }, i);
    assert.ok(held.pending);
    const saved = await store.finishTurn(id, held.pending, answer(i));
    assert.equal(saved?.turns.length, i + 1);
    assert.equal(saved?.left, 4 - i);
    assert.deepEqual((await store.guestState(token, AD_WORK)).view, saved);
  }
  assert.equal((await store.reserveTurn(token, { id, work: AD_WORK, scene: "wish" }, 5)).error, "limit");
  assert.equal((await store.reserveTurn(token, { id, work: AD_WORK, scene: "box" }, 0)).error, "limit");
  const results = await Promise.all([store.enterTrialRoom("reader", { id, token }), store.enterTrialRoom("reader", { id, token })]);
  const [room] = await db.select().from(chatRooms);
  assert.equal(room.messageCount, 10);
  assert.equal(room.guestTurns, 5);
  assert.equal(roomScenario(work, room).firstMessage, openings.wish.firstMessage);
  assert.equal(results.filter(r => "first" in r && r.first).length, 1);
  assert.ok(results.every(r => "roomId" in r && r.roomId === room.id));
  assert.deepEqual(await store.enterTrialRoom("reader", { scene: "wish" }), { roomId: room.id });
  assert.deepEqual(await store.enterTrialRoom("other", { id, token }), { error: "expired" });
  assert.equal((await store.guestState(token, AD_WORK)).view, null);
  assert.deepEqual((await db.select().from(guestChats))[0].turns, []);
  assert.equal((await db.select().from(chatRooms)).length, 1);
  const history = await db.select().from(messages).orderBy(asc(messages.createdAt));
  assert.deepEqual(history.map(m => m.content), Array.from({ length: 5 }, (_, i) => [answer(i).text, answer(i).answer]).flat());
  assert.ok(history.every(m => m.readerSubmit === null));
  assert.ok(history.every(m => !m.cost && !m.paidCost && m.createdAt >= room.createdAt));
});

test("기존 회원의 다른 방에 합치지 않으며 숨김, 성인 전환, 차단, 만료를 다시 확인한다", async () => {
  const { id } = await store.createGuest(token, AD_WORK, "box");
  const old = await db.insert(chatRooms).values({ userId: "reader", characterId: AD_WORK }).returning();
  const held = await store.reserveTurn(token, { id, work: AD_WORK, scene: "box" }, 0);
  await db.update(characters).set({ isAdult: true });
  assert.equal(await store.finishTurn(id, held.pending!, answer(0)), null);
  await store.finishTurn(id, held.pending!);
  for (const changed of [{ isAdult: true }, { isAdult: false, moderation: "hidden" }, { moderation: "ok", visibility: "link" },
    { visibility: "public", reviewStatus: "pending" }, { reviewStatus: "approved", scenarios: [] }]) {
    await db.update(characters).set(changed);
    assert.deepEqual(await store.enterTrialRoom("reader", { id, token }), { error: "blocked" });
  }
  await db.update(characters).set({ scenarios: [first] });
  await db.insert(userBlocks).values({ blockerId: "creator", blockedId: "reader" });
  assert.deepEqual(await store.enterTrialRoom("reader", { id, token }), { error: "blocked" });
  await db.delete(userBlocks);
  const existing = await store.enterTrialRoom("reader", { scene: "box" });
  assert.ok("roomId" in existing && existing.roomId !== old[0].id);
  await db.update(guestChats).set({ expiresAt: new Date(0) }).where(eq(guestChats.id, id));
  assert.equal((await store.guestState(token, AD_WORK)).view, null);
  assert.deepEqual(await store.enterTrialRoom("reader", { id, token }), { error: "expired" });
});
