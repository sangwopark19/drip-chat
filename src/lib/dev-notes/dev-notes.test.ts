import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { feedbackThreads, notifications, user } from "@/db/schema";
import { DevNoteError, devNoteStats, deleteDevNote, latestDevNote, listDevNotes, listRoadmap, saveDevNote, saveRoadmapItem, shippedThreadIds } from "./data";
import { blockedInfo, devNoteSchema, riskyWords, roadmapSchema, type DevNoteInput } from "./shared";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

const people = ["maker", "reader", "staff"];
const threads = { lore: crypto.randomUUID(), theme: crypto.randomUUID(), asset: crypto.randomUUID() };

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values(people.map((id) => ({ id, name: id, email: `${id}@example.test` })));
  await db.insert(feedbackThreads).values([
    { id: threads.lore, ownerId: "maker", category: "creation", title: "로어북을 더 많이" },
    { id: threads.theme, ownerId: "maker", category: "idea", title: "라이트 테마" },
    { id: threads.asset, ownerId: "reader", category: "creation", title: "에셋을 인물별로" },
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
  assert.equal(sent.href, `/dev-notes#note-${draft.id}`);

  // 다시 저장해도 또 알리지 않고, 새로 연결한 피드백의 작성자만 알린다.
  assert.equal((await saveDevNote(note({ id: draft.id, published: true, threadIds: [threads.lore, threads.theme] }), now)).notified, 0);
  assert.equal((await saveDevNote(note({ id: draft.id, published: true, threadIds: [threads.lore, threads.theme, threads.asset] }), now)).notified, 1);
  assert.equal((await inbox("maker")).length, 1);
  assert.equal((await inbox("reader")).length, 1);

  const shipped = await shippedThreadIds([threads.lore, threads.asset, crypto.randomUUID()], now);
  assert.equal(shipped.get(threads.lore), draft.id);
  assert.equal(shipped.size, 2);
  assert.deepEqual(await devNoteStats(now), { updates: 1, requested: 2 });
  assert.equal((await latestDevNote(now))?.id, draft.id);

  // 노트를 지워도 피드백은 남는다.
  await deleteDevNote(draft.id);
  assert.equal((await db.select().from(feedbackThreads)).length, 3);
  assert.equal((await shippedThreadIds([threads.lore], now)).size, 0);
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
