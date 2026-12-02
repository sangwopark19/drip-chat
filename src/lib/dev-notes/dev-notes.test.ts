import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { feedbackThreads, notifications, user } from "@/db/schema";
import {
  DevNoteError,
  devNoteStats,
  deleteDevNote,
  feedbackLinkOptions,
  getDevNote,
  latestDevNote,
  listDevNotes,
  listRoadmap,
  saveDevNote,
  saveRoadmapItem,
  shippedThreadIds,
} from "./data";
import { blockedInfo, devNoteHref, devNoteSchema, riskyWords, roadmapSchema, type DevNoteInput } from "./shared";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

const people = ["maker", "reader", "staff"];
const threads = { lore: crypto.randomUUID(), theme: crypto.randomUUID(), asset: crypto.randomUUID(), slots: crypto.randomUUID() };

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values(people.map((id) => ({ id, name: id, email: `${id}@example.test` })));
  await db.insert(feedbackThreads).values([
    { id: threads.lore, ownerId: "maker", category: "creation", title: "로어북을 더 많이" },
    { id: threads.theme, ownerId: "maker", category: "idea", title: "라이트 테마" },
    { id: threads.asset, ownerId: "reader", category: "creation", title: "에셋을 인물별로" },
    // 최근 목록 밖으로 밀려난 오래된 피드백
    { id: threads.slots, ownerId: "maker", category: "creation", title: "세계관 슬롯을 늘려 주세요", createdAt: new Date("2026-01-01T00:00:00Z") },
  ]);
});
after(() => closeDb());

const note = (patch: Partial<DevNoteInput> = {}) =>
  devNoteSchema.parse({
    title: "다인캐 제작이 편해졌어요",
    summary: "",
    items: [
      { kind: "improve", text: "로어북을 100개까지 만들 수 있어요", requested: true },
      { kind: "new", text: "라이트 테마를 골라요", requested: true },
      { kind: "fix", text: "긴 대화에서 기억이 잘리던 문제를 고쳤어요", requested: false },
    ],
    published: false,
    publishedAt: null,
    threadIds: [],
    ...patch,
  });

const inbox = async (userId: string) => db.select().from(notifications).where(eq(notifications.userId, userId));

test("이메일·전화번호·PR 번호는 저장을 막고, 내부 단어는 경고만 한다", () => {
  assert.deepEqual(blockedInfo("문의는 maker@example.com 으로"), ["이메일 주소"]);
  assert.deepEqual(blockedInfo("010-1234-5678로 연락"), ["전화번호"]);
  assert.deepEqual(blockedInfo("PR #95에서 고침"), ["PR·이슈 번호"]);
  assert.deepEqual(blockedInfo("로어북 100개, 메인 프롬프트 1만 자, 2026년 12월 2일"), []);
  assert.equal(devNoteSchema.safeParse({ ...note(), items: [{ kind: "fix", text: "연락처 010 1234 5678", requested: false }] }).success, false);
  assert.equal(roadmapSchema.safeParse({ title: "a@b.co 요청", description: "", status: "reviewing", requested: true, visible: true, sortOrder: 0 }).success, false);
  assert.deepEqual(riskyWords("Venice 원가가 내려서 마이그레이션"), ["비용·수익", "AI 공급사·내부 서비스", "내부 작업"]);
  assert.deepEqual(riskyWords("간편 로그인으로 가입하고 바로 대화해요"), []);
});

test("비공개 초안은 보이지 않고, 공개하면 연결한 피드백 작성자에게 한 번만 알린다", async () => {
  const now = new Date("2026-12-02T06:00:00Z");
  const draft = await saveDevNote(note({ threadIds: [threads.lore, threads.theme] }), now);
  assert.equal(draft.notified, 0);
  assert.equal((await listDevNotes(10, now)).items.length, 0);
  assert.equal((await inbox("maker")).length, 0);

  // 같은 작성자의 피드백 두 건은 알림 한 건으로 묶는다.
  const published = await saveDevNote(note({ id: draft.id, published: true, threadIds: [threads.lore, threads.theme] }), now);
  assert.equal(published.notified, 1);
  const [sent] = await inbox("maker");
  assert.equal(sent.title, "보내 주신 의견이 반영됐어요");
  assert.equal(sent.href, `/dev-notes?note=${draft.id}#note-${draft.id}`);
  assert.equal(sent.href, devNoteHref(draft.id));

  // 다시 저장해도 또 알리지 않는다. 이미 알린 작성자의 피드백을 나중에 더 연결해도 다시 알리지 않는다.
  assert.equal((await saveDevNote(note({ id: draft.id, published: true, threadIds: [threads.lore, threads.theme] }), now)).notified, 0);
  assert.equal((await saveDevNote(note({ id: draft.id, published: true, threadIds: [threads.lore, threads.theme, threads.slots] }), now)).notified, 0);
  // 새로 연결한 다른 작성자에게만 알린다.
  assert.equal((await saveDevNote(note({ id: draft.id, published: true, threadIds: [threads.lore, threads.theme, threads.slots, threads.asset] }), now)).notified, 1);
  assert.equal((await inbox("maker")).length, 1);
  assert.equal((await inbox("reader")).length, 1);

  const shipped = await shippedThreadIds([threads.lore, threads.asset, crypto.randomUUID()], now);
  assert.equal(shipped.get(threads.lore), draft.id);
  assert.equal(shipped.size, 2);
  assert.deepEqual(await devNoteStats(now), { updates: 1, requested: 2 });
  assert.equal((await latestDevNote(now))?.id, draft.id);

  // 노트를 지워도 피드백은 남는다.
  await deleteDevNote(draft.id);
  assert.equal((await db.select().from(feedbackThreads)).length, Object.keys(threads).length);
  assert.equal((await shippedThreadIds([threads.lore], now)).size, 0);
});

test("링크로 연 노트는 목록 첫 페이지 밖이어도 읽고, 비공개 노트는 읽지 않는다", async () => {
  const now = new Date("2026-12-02T06:00:00Z");
  const old = await saveDevNote(note({ title: "오래된 노트", published: true, publishedAt: "2026-09-01T00:00:00Z" }), now);
  const hidden = await saveDevNote(note({ title: "비공개 노트" }), now);
  const recent = [];
  for (let i = 0; i < 3; i++) recent.push(await saveDevNote(note({ title: `최근 노트 ${i}`, published: true, publishedAt: `2026-11-2${i}T00:00:00Z` }), now));
  assert.equal((await listDevNotes(2, now)).items.some((n) => n.id === old.id), false);
  assert.equal((await getDevNote(old.id, now))?.title, "오래된 노트");
  assert.equal(await getDevNote(hidden.id, now), null);
  assert.equal(await getDevNote("not-a-uuid", now), null);
  for (const { id } of [old, hidden, ...recent]) await deleteDevNote(id);
});

test("피드백 후보는 최근 목록 밖의 연결된 피드백을 포함하고, 검색은 전체에서 찾는다", async () => {
  const recentOnly = await feedbackLinkOptions({ limit: 1 });
  assert.equal(recentOnly.some((f) => f.id === threads.slots), false);
  const withLinked = await feedbackLinkOptions({ limit: 1, include: [threads.slots] });
  assert.ok(withLinked.some((f) => f.id === threads.slots));
  assert.deepEqual((await feedbackLinkOptions({ limit: 50, search: "슬롯" })).map((f) => f.id), [threads.slots]);
  assert.deepEqual((await feedbackLinkOptions({ limit: 50, search: "reader" })).map((f) => f.id), [threads.asset]);
});

test("예약 게시는 막고, 한 달이 지난 노트는 집계에서 빠진다", async () => {
  const now = new Date("2026-12-02T06:00:00Z");
  await assert.rejects(saveDevNote(note({ published: true, publishedAt: "2026-12-03T00:00:00Z" }), now), DevNoteError);
  await saveDevNote(note({ title: "지난달 노트", published: true, publishedAt: "2026-10-20T00:00:00Z" }), now);
  const recent = await saveDevNote(note({ title: "이번 주 노트", published: true, publishedAt: "2026-12-01T00:00:00Z" }), now);
  assert.deepEqual(await devNoteStats(now), { updates: 1, requested: 2 });
  const { items } = await listDevNotes(1, now);
  assert.equal(items[0].id, recent.id);
});

test("살펴보는 항목은 숨긴 것을 빼고 만드는 중 → 만들 예정 → 검토 중 순서로 보인다", async () => {
  const item = (title: string, status: "reviewing" | "planned" | "building", visible = true, sortOrder = 0) =>
    saveRoadmapItem(roadmapSchema.parse({ title, description: "", status, requested: true, visible, sortOrder }));
  await item("발화자 이미지", "reviewing", true, 1);
  await item("명령어", "reviewing", true, 0);
  await item("에셋 인물별 정리", "building");
  await item("숨긴 항목", "planned", false);
  assert.deepEqual((await listRoadmap()).map((r) => r.title), ["에셋 인물별 정리", "명령어", "발화자 이미지"]);
});
