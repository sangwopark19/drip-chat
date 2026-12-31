import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { roomClassifications } from "@/db/mobile-access";
import { categories, characters, characterTags, chatRooms, checkIns, contentBlocks, homeSections, messages, personas, tags, user, userBlocks } from "@/db/schema";
import { genreFilter, visibleTopic } from "@/lib/genre";
import type { CurrentUser } from "@/lib/session";
import { kstDay } from "@/lib/points";
import { READER_WORD_SINCE } from "@/lib/reader-word";

// Next 요청 바깥에서도 조회·권한 조건은 실제 SQL로 검사한다.
export async function connection() {}
export function refresh() {}
let queries: typeof import("./characters");
let social: typeof import("./social");
let home: typeof import("./home");
let chats: typeof import("./chats");
let discoverTabs: typeof import("./discover-tabs");
let wallet: typeof import("./wallet");
let roomActions: typeof import("@/app/(main)/chats/actions");
let reader: CurrentUser | null = { id: "viewer" } as CurrentUser;
export async function getCurrentUser() { return reader; }

const workIds = new Map<string, string>();
before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["next/server", "next/navigation", "next/cache", "@/lib/auth"].includes(id) ||
        (id === "@/lib/session" && context.parentURL?.endsWith("chats/actions.ts"))) {
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      }
      return next(id, context);
    },
  });
  try {
    queries = await import("./characters");
    social = await import("./social");
    home = await import("./home");
    chats = await import("./chats");
    discoverTabs = await import("./discover-tabs");
    wallet = await import("./wallet");
    roomActions = await import("@/app/(main)/chats/actions");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(user).values(["viewer", "maker", "other", "muted"].map(id => ({ id, name: id, email: id + "@example.invalid" })));
  await db.insert(categories).values([{ id: "romance", name: "로맨스" }, { id: "rofan", name: "로맨스판타지" }]);
  const base = { creatorId: "other", status: "published", visibility: "public", reviewStatus: "approved", pairing: "none", categoryId: "romance" };
  const works = await db.insert(characters).values([
    { ...base, name: "표제", creatorId: "maker", pairing: "gl", isOfficial: true },
    { ...base, name: "같은 제작자", creatorId: "maker", pairing: "gl", isOfficial: true },
    { ...base, name: "혼합", pairing: "both" },
    { ...base, name: "로판", categoryId: "rofan", isExclusive: true },
    { ...base, name: "소재 일치", categoryId: null },
    { ...base, name: "일부 일치", categoryId: null },
    { ...base, name: "무관", categoryId: null },
    { ...base, name: "성인", isAdult: true },
    { ...base, name: "심사", reviewStatus: "pending" },
    { ...base, name: "비공개", visibility: "private" },
    { ...base, name: "링크", visibility: "link" },
    { ...base, name: "숨김", moderation: "hidden" },
    { ...base, name: "삭제", status: "deleted" },
    { ...base, name: "태그 차단" },
    { ...base, name: "작품 차단" },
    { ...base, name: "제작자 차단", creatorId: "muted" },
  ]).returning({ id: characters.id, name: characters.name });
  for (const { id, name } of works) workIds.set(name, id);
  for (const work of works) {
    const labels = work.name === "소재 일치" ? ["로맨스판타지", "기차역"] :
      work.name === "일부 일치" ? ["로맨스판타지가아님"] :
      work.name === "표제" ? ["GL", "밤", "막차", "기차역"] : [work.name];
    for (const [sortOrder, name] of labels.entries()) {
      const [tag] = await db.insert(tags).values({ name }).onConflictDoUpdate({ target: tags.name, set: { name } }).returning();
      await db.insert(characterTags).values({ characterId: work.id, tagId: tag.id, sortOrder });
    }
  }
  await db.insert(contentBlocks).values([
    { userId: "viewer", kind: "tag", value: "태그 차단" },
    { userId: "viewer", kind: "character", value: workIds.get("작품 차단")! },
  ]);
  await db.insert(userBlocks).values({ blockerId: "muted", blockedId: "viewer" });
});
after(closeDb);

test("작품과 한 번에 조회한 태그는 제작자가 정한 순서를 지킨다", async () => {
  const item = await queries.getCharacter(workIds.get("표제")!);
  assert.deepEqual(item?.tags, ["GL", "밤", "막차", "기차역"]);
});

test("관계 미지정·단독·장르와 소재 조합은 공개 상태, 연령, 양방향 차단을 지킨다", async () => {
  const opts = genreFilter("romance", "none");
  const works = await queries.listCharacters({ viewer: reader, ...opts });
  assert.deepEqual(works.map(w => w.name).sort(), ["로판", "소재 일치"].sort());
  const topics = await queries.collectionTopics(reader, opts);
  assert.deepEqual(topics.sort(), ["로맨스판타지", "로판", "기차역"].sort());
  assert.equal(visibleTopic("무관", topics), undefined);
  assert.equal(visibleTopic("기차역", topics), "기차역");
  assert.deepEqual((await queries.listCharacters({ viewer: reader, ...genreFilter("drip-only", "none") })).map(w => w.name), ["로판"]);
  assert.deepEqual((await queries.rankCharacters({ viewer: reader, pairing: "gl", tag: "막차", hours: null })).map(w => w.name), ["표제"]);
  assert.deepEqual((await queries.listCharacters({ viewer: reader, ...genreFilter("hl") })).map(w => w.name), ["혼합"]);
  const mature = { ...reader!, adultContentVisible: true, adultVerified: true, showAdult: true };
  assert.ok((await queries.collectionTopics(mature, opts)).includes("성인"));
  assert.ok(!(await queries.collectionTopics(mature, { ...opts, generalOnly: true })).includes("성인"));
});

test("장르 작품이 하나뿐이면 다른 커플링 대신 실제 소재가 같은 미지정 작품을 권한다", async () => {
  const result = await social.recommendedCharacters({
    viewer: reader, pairing: "gl", tags: ["GL", "밤", "막차", "기차역"], categoryId: "romance",
    characterId: workIds.get("표제")!, creatorId: "maker",
  });
  assert.deepEqual(result.map(r => r.name), ["소재 일치", "로판"]);
});

test("이어보기 고정은 로그인한 본인의 접근 가능한 방만 허용하고 원래 방으로 이어진다", async () => {
  const owner = reader!;
  const [old, recent, other, hidden] = await db.insert(chatRooms).values([
    { userId: owner.id, characterId: workIds.get("표제")!, lastMessageAt: new Date(1) },
    { userId: owner.id, characterId: workIds.get("표제")!, lastMessageAt: new Date(2) },
    { userId: "other", characterId: workIds.get("표제")! },
    { userId: owner.id, characterId: workIds.get("성인")! },
  ]).returning({ id: chatRooms.id });
  assert.equal((await home.recentResumes(owner))[0].roomId, recent.id);
  assert.equal((await roomActions.saveResumeHint(other.id, "promise")).ok, false);
  assert.equal((await roomActions.saveResumeHint(hidden.id, "promise")).ok, false);
  assert.equal((await roomActions.saveResumeHint(old.id, "본문" as never)).ok, false);
  assert.equal((await roomActions.saveResumeHint(old.id, "choose")).ok, true);
  const [pinned] = await home.recentResumes(owner);
  assert.equal(pinned.roomId, old.id);
  assert.equal(pinned.resumeHint, "choose");
  assert.deepEqual(await home.recentResumes(owner, 8, [workIds.get("표제")!]), []);
  assert.equal((await home.recentResumes(owner))[0].roomId, old.id);
  assert.equal((await roomActions.saveResumeHint(old.id, null)).ok, true);
  assert.equal((await home.recentResumes(owner))[0].roomId, recent.id);
  // 홈은 맨 앞 방의 마지막 한 줄만 읽고, 남의 방과 19세 작품의 내용은 띄우지 않는다.
  await db.insert(messages).values([recent, other, hidden].map(({ id }) => ({ id: "last-" + id, roomId: id, role: "assistant", content: "*문을 연다.* “내일도 올 거지?”" })));
  assert.deepEqual((await home.homePersonal(owner, "all", [])).lead, { last: { line: "내일도 올 거지?", quoted: true, mine: false }, free: 0 });
  for (const { id } of [other, hidden]) assert.equal(await chats.roomLastLine(owner, id), null);
  reader = null;
  assert.equal((await roomActions.saveResumeHint(old.id, "ask")).ok, false);
  reader = owner;
});

test("공식 두 편과 온리 한 편도 설정한 순서의 줄로 남고 일반 섹션은 세 편부터 나온다", async () => {
  const automatic = await home.getHomeSections(reader, "all");
  assert.deepEqual(automatic.map(s => [s.kind, s.rowOnly]), [["exclusive", true]]);
  await db.insert(homeSections).values([
    { kind: "official", title: "공식 모음", sortOrder: 0 },
    { kind: "exclusive", title: "온리 모음", sortOrder: 1 },
    { kind: "gl", title: "GL 모음", sortOrder: 2 },
  ]);
  const configured = await home.getHomeSections(reader, "all");
  assert.deepEqual(configured.map(s => [s.title, s.items.length, !!s.rowOnly]), [
    ["공식 모음", 2, false], ["온리 모음", 1, false],
  ]);
  assert.deepEqual((await home.getHomeSections(reader, "bl")).map(s => s.title), ["온리 모음"]);
});

test("성인작 잠금 화면은 상세 접근과 공개 목록의 인증 기준을 바꾸지 않는다", async () => {
  const work = (await queries.getCharacter(workIds.get("성인")!))!;
  const enabled = { ...reader!, adultContentVisible: true, showAdult: true, adultVerified: true };
  for (const [who, reason] of [
    [null, "adult_login"], [{ ...enabled, adultVerified: false }, "adult_verify"],
    [{ ...enabled, showAdult: false }, "adult_toggle"], [{ ...enabled, adultContentVisible: false }, "adult_closed"],
    [enabled, "ok"],
  ] as const) {
    assert.equal(queries.characterAccess(work, who), reason);
    assert.equal(queries.canViewCharacter(work, who), reason === "ok");
    const rows = await queries.listCharacters({ viewer: who, ids: [work.id] });
    assert.equal(rows.length, reason === "ok" ? 1 : 0);
  }
  assert.equal(queries.characterAccess(work, null, false), "adult_closed");
  assert.equal(queries.characterAccess({ ...work, visibility: "private" }, null), "private");
  assert.equal(queries.characterAccess({ ...work, reviewStatus: "pending" }, null), "reviewing");
});

test("탐색 탭은 실제로 공개한 작품만 세고 성인작은 볼 수 있는 사람에게만 더한다", async () => {
  await db.update(characters).set({ publishedAt: new Date(Date.now() - 3_600_000) }).where(eq(characters.id, workIds.get("무관")!));
  const { general, all } = await discoverTabs.countTabWorks();
  assert.deepEqual(general, { "/bl": 1, "/hl": 1, "/gl": 2, "/romance": 8, "/new": 1, "/today": 1, "/drip-only": 1, "/official": 2 });
  assert.deepEqual(all, { ...general, "/romance": 9 });
});

test("첫 대화 추천은 공식작을 앞세우고 이미 대화한 작품을 뺀다", async () => {
  const [official, other] = [workIds.get("표제")!, workIds.get("로판")!];
  const all = (await home.firstChatPicks(reader!, "all")).map(c => c.id);
  assert.equal(all.length, 6);
  assert.deepEqual(new Set(all.slice(0, 2)), new Set([official, workIds.get("같은 제작자")!]));
  const rest = (await home.firstChatPicks(reader!, "all", [official, other], 20)).map(c => c.id);
  assert.equal(rest[0], workIds.get("같은 제작자"));
  assert.equal(new Set(rest).size, rest.length);
  assert.ok(!rest.includes(official) && !rest.includes(other));
});

test("홈·마이의 출석 버튼은 오늘 받을 크라운을 보이고, 이미 받았거나 정지된 계정에는 없다", async () => {
  const me = { id: "viewer", emailVerified: true, suspendedUntil: null };
  const reward = await wallet.todayReward(me);
  assert.ok(reward && reward > 0);
  assert.equal(reward, (await wallet.checkinStatus(me.id)).preview.total);
  assert.equal(await wallet.todayReward({ ...me, suspendedUntil: new Date(Date.now() + 60_000) }), null);
  await db.insert(checkIns).values({ userId: me.id, day: kstDay(), reward });
  assert.equal(await wallet.todayReward(me), null);
});

test("대화 목록과 홈 미리보기는 방 안과 같은 말로 독자를 부른다 (lib/chat/context.ts resolvePersona)", async () => {
  const since = READER_WORD_SINCE.getTime();
  const [persona] = await db.insert(personas).values({ userId: "muted", name: "민준" }).returning({ id: personas.id });
  const [source] = await db.insert(chatRooms).values({ userId: "muted", characterId: workIds.get("표제")!, createdAt: new Date(since - 1000) })
    .returning({ id: chatRooms.id });
  const cases: { at: number; adScene?: string; alias?: string; messageAt?: number; personaId?: string; branchedFrom?: string; word: string }[] = [
    { at: 60_000, messageAt: 5000, branchedFrom: source.id, word: "나" },
    { at: -1, word: "나" },
    { at: 1000, word: "당신" },
    { at: 1000, messageAt: -5000, word: "나" },
    { at: 1000, adScene: "wish", word: "나" },
    { at: -1000, alias: "선배", word: "선배" },
    { at: 1000, alias: "  ", word: "당신" },
    { at: 1000, alias: "선배", personaId: persona.id, word: "민준" },
  ];
  for (const item of cases) {
    const [room] = await db.insert(chatRooms).values({
      userId: "muted", characterId: workIds.get("표제")!, adScene: item.adScene, personaId: item.personaId, branchedFrom: item.branchedFrom,
      createdAt: new Date(since + item.at),
    }).returning({ id: chatRooms.id });
    if (item.alias !== undefined) await db.insert(roomClassifications).values({ roomId: room.id, adultSeen: false, alias: item.alias });
    if (item.messageAt !== undefined) {
      await db.insert(messages).values({ id: "word-" + room.id, roomId: room.id, role: "user", content: "안녕", createdAt: new Date(since + item.messageAt) });
    }
    const [row] = await db.select(chats.roomPreviewColumns).from(chatRooms)
      .innerJoin(characters, eq(characters.id, chatRooms.characterId)).where(eq(chatRooms.id, room.id));
    assert.equal(chats.previewUser(row), item.word, JSON.stringify(item));
    await db.delete(chatRooms).where(eq(chatRooms.id, room.id));
  }
  await db.delete(chatRooms).where(eq(chatRooms.id, source.id));
  await db.delete(personas).where(eq(personas.id, persona.id));
});
