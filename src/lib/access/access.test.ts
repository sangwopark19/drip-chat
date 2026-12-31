import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "@/db";
import { roomClassifications, workVersions } from "@/db/mobile-access";
import { characters, chatGenerations, chatRooms, messages, storageDeletions, user, worlds } from "@/db/schema";
import {
  approveMemory,
  approveMessage,
  authorizeRoom,
  classifyRoom,
  deleteRooms,
  handleStart,
  listWorks,
  readRoom,
  readWork,
  recentRooms,
  reviewWork,
  savePosition,
  setBlock,
  submitWork,
} from "./index";

const client = new PGlite();
const local = drizzle(client);
const db = local as unknown as Database;
const install = randomUUID();
const scenario = {
  id: "station",
  title: "기차역",
  situation: "도착",
  firstMessage: "안녕",
  date: "",
  location: "",
  playGuide: "",
  replySuggestions: [],
};

before(async () => {
  await migrate(local, { migrationsFolder: "./drizzle" });
  await db.insert(user).values(
    ["A", "B", "C"].map((id) => ({
      id,
      name: "표시금지",
      email: id + "@example.invalid",
      role: id === "B" ? "admin" : "user",
    })),
  );
});
after(() => client.close());

async function seed() {
  const [work] = await db
    .insert(characters)
    .values({
      creatorId: "C",
      status: "published",
      name: "책갈피",
      scenarios: [scenario],
      systemPrompt: "표시금지",
    })
    .returning();
  const version = await submitWork(db, "C", work.id);
  assert.ok(await reviewWork(db, version.id, "approved"));
  const [room] = await db
    .insert(chatRooms)
    .values({
      characterId: work.id,
      userId: "A",
      memoryBook: "책을 읽고 있다",
      title: "표시금지",
      eventSeq: 4,
    })
    .returning();
  const messageId = randomUUID();
  await db.insert(messages).values({
    id: messageId,
    roomId: room.id,
    role: "assistant",
    content: "책갈피",
    variants: ["표시금지"],
    audio: { url: "표시금지", hash: "" },
    meta: { location: "표시금지" },
  });
  return { workId: work.id, roomId: room.id, messageId };
}

test("V05 일반 승인본만 읽고 세계관 변경과 역순 심사에서 이전 승인본을 유지한다", async () => {
  const { workId } = await seed();
  const world = { name: "배경", prompt: "표시금지", keywordBooks: [] };
  const [{ id }] = await db
    .insert(worlds)
    .values({ creatorId: "C", ...world, approved: world })
    .returning();
  await db.update(characters).set({ name: "표시금지", worldId: id }).where(eq(characters.id, workId));
  const v2 = await submitWork(db, "C", workId);
  await db
    .update(worlds)
    .set({ approved: { ...world, name: "수정" } })
    .where(eq(worlds.id, id));
  assert.equal(await reviewWork(db, v2.id, "approved"), false);
  assert.doesNotMatch(JSON.stringify(await listWorks(db)), /표시금지/);
  const v3 = await submitWork(db, "C", workId);
  const v4 = await submitWork(db, "C", workId);
  assert.equal(await reviewWork(db, v3.id, "approved"), false);
  assert.equal((await readWork(db, "C", workId))?.title, "책갈피");
  assert.ok(await reviewWork(db, v4.id, "limited"));
  for (const uid of [undefined, "A", "B", "C"]) assert.equal(await readWork(db, uid, workId), null);
});

test("V05 성인으로 전환했다가 재승인해도 기존 방과 분기는 복구하지 않는다", async () => {
  const { workId, roomId } = await seed();
  assert.ok(await classifyRoom(db, roomId, false));
  await db.update(characters).set({ isAdult: true }).where(eq(characters.id, workId));
  assert.equal(await authorizeRoom(db, "A", roomId), null);
  for (const uid of [undefined, "B", "C"]) assert.equal(await readWork(db, uid, workId), null);
  await db.update(characters).set({ isAdult: false }).where(eq(characters.id, workId));
  assert.equal(await readWork(db, "C", workId), null);
  const version = await submitWork(db, "C", workId);
  assert.ok(await reviewWork(db, version.id, "approved"));
  assert.equal(await classifyRoom(db, roomId, false), false);
  assert.equal(await readRoom(db, "A", roomId), null);
  const [branch] = await db
    .insert(chatRooms)
    .values({ userId: "A", characterId: workId, branchedFrom: roomId })
    .returning();
  assert.equal(await classifyRoom(db, branch.id, false), false);
});

test("V07 웹 방과 메모리북은 판정 이후 공유하고 위치는 설치별로 복원한다", async () => {
  const { roomId, messageId } = await seed();
  assert.equal(await readRoom(db, "A", roomId), null);
  assert.ok(await classifyRoom(db, roomId, false));
  assert.equal(await readRoom(db, "B", roomId), null);
  assert.equal(await approveMemory(db, roomId, "책을 읽고 있다"), false);
  assert.deepEqual((await readRoom(db, "A", roomId))?.messages, []);
  assert.equal(await approveMessage(db, roomId, messageId, "다른 내용"), false);
  assert.ok(await approveMessage(db, roomId, messageId, "책갈피"));
  assert.ok(await approveMemory(db, roomId, "책을 읽고 있다"));
  const position = { messageId, seq: 4, offset: 24 };
  assert.ok(await savePosition(db, "A", roomId, install, { ...position, readSeq: 4, foreground: false }));
  assert.equal(
    await savePosition(db, "A", roomId, install, { ...position, seq: 2, readSeq: 2, foreground: true }),
    false,
  );
  await db.insert(chatGenerations).values({ id: "g", roomId, messageId, kind: "submit", text: "표시금지" });
  const restored = await readRoom(db, "A", roomId, install);
  assert.deepEqual(restored?.position, position);
  assert.equal(restored?.messages[0]?.id, messageId);
  assert.equal(restored?.memory, "책을 읽고 있다");
  assert.equal(restored?.activeGeneration, "g");
  assert.doesNotMatch(JSON.stringify(restored), /표시금지/);
  assert.equal((await readRoom(db, "A", roomId, randomUUID()))?.position, null);
  assert.equal((await recentRooms(db, "A", install)).find((r) => r.roomId === roomId)?.position?.offset, 24);
  // 작품 상세의 '이어서 대화하기'는 본인의 방이 있는 장면에만 붙는다.
  const { withTalking } = await import("./catalog");
  const [{ workId, key }] = await db.select({ workId: chatRooms.characterId, key: roomClassifications.scenarioKey }).from(chatRooms)
    .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id)).where(eq(chatRooms.id, roomId));
  const work = { workId, scenes: [{ key: key! }, { key: "다른 장면" }] };
  assert.deepEqual((await withTalking(db, "A", [work], workId))[0].scenes, [{ key, talking: 1 }, { key: "다른 장면" }]);
  assert.deepEqual(await withTalking(db, "B", [work]), [work]);
  // 목록의 마지막 한 줄은 검사를 통과한 글에서만 온다.
  const listed = async () => (await recentRooms(db, "A", install)).find((r) => r.roomId === roomId);
  assert.equal((await listed())?.last?.line, "책갈피");
  assert.ok((await listed())?.lastAt);
  await db.update(messages).set({ content: "수정" }).where(eq(messages.id, messageId));
  assert.equal((await listed())?.last, undefined);
  const changed = await readRoom(db, "A", roomId, install);
  assert.deepEqual(changed?.messages, []);
  assert.equal(changed?.memory, "");
  assert.equal(changed?.position, null);
});

test("채팅 목록 편집은 본인 방만 지우고 파일을 정리 대기열에 쌓는다", async () => {
  const { roomId } = await seed();
  assert.equal(await deleteRooms(db, "B", [roomId]), 0);
  assert.equal(await deleteRooms(db, "A", [roomId, randomUUID()]), 1);
  assert.equal((await db.select().from(chatRooms).where(eq(chatRooms.id, roomId))).length, 0);
  assert.ok((await db.select().from(storageDeletions)).some((row) => row.key.includes(roomId)));
});

test("V02 게스트 장면 선택을 같은 설치에서 한 번만 인수하고 변경된 제출과 다른 계정은 거절한다", async () => {
  const { workId } = await seed();
  const post = async (path: string, body: unknown, userId: string | null, device = install) => {
    const request = new Request("https://local.invalid" + path, { method: "POST", body: JSON.stringify(body) });
    const response = await handleStart(request, path, db, { userId, install: device });
    assert.ok(response);
    return { status: response.status, ...(await response.json()) };
  };
  const select = async () => (await post("/intents", { workId, version: 1, sceneKey: "station" }, null)).data.intent;
  const input = { intent: await select(), mode: "new" };
  assert.equal((await post("/rooms", input, "A", randomUUID())).status, 410);
  const [a, b] = await Promise.all([post("/rooms", input, "A"), post("/rooms", input, "A")]);
  assert.equal(a.status, 200);
  assert.equal(a.data.roomId, b.data.roomId);
  const [opened] = await db.select({ alias: roomClassifications.alias }).from(roomClassifications).where(eq(roomClassifications.roomId, a.data.roomId));
  assert.equal(opened.alias, "당신", "호칭을 정하지 않고 앱에서 연 방");
  assert.equal((await post("/rooms", input, "B")).status, 410);
  assert.equal((await post("/rooms", { ...input, alias: "다른 호칭" }, "A")).status, 409);
  const [previous] = await db.insert(chatRooms).values({ userId: "B", characterId: workId }).returning();
  await classifyRoom(db, previous.id, false, "station");
  const resume = async () => (await post("/rooms", { intent: await select(), mode: "resume" }, "B")).data.roomId;
  const testId = await resume();
  assert.notEqual(testId, previous.id);
  assert.equal(await resume(), testId);
  assert.equal((await readRoom(db, "B", testId))?.adminTest, true);
  assert.equal(await readRoom(db, "B", previous.id), null);
  assert.equal((await readRoom(db, "A", a.data.roomId))?.adminTest, false);
  const intent = await select();
  await db
    .update(characters)
    .set({ scenarios: [{ ...scenario, id: "changed" }] })
    .where(eq(characters.id, workId));
  assert.equal((await post("/rooms", { intent, mode: "new" }, "A")).status, 409);
});

test("V11 한쪽 차단을 해제해도 다른 쪽 차단이나 역차단이 남으면 방과 최근 목록 모두 숨긴다", async () => {
  const { roomId, workId } = await seed();
  await classifyRoom(db, roomId, false);
  await setBlock(db, "A", "character", workId, true);
  await setBlock(db, "A", "user", "C", true);
  await setBlock(db, "A", "character", workId, false);
  assert.equal(await readRoom(db, "A", roomId), null);
  assert.deepEqual(await recentRooms(db, "A"), []);
  await setBlock(db, "C", "user", "A", true);
  await setBlock(db, "A", "user", "C", false);
  assert.equal(await readWork(db, "A", workId), null);
  await setBlock(db, "C", "user", "A", false);
  assert.ok(await readRoom(db, "A", roomId));
});

test("V11 제출한 버전과 고른 항목만 암호화하며 동시 중복, 수정, 원본 삭제, 열람과 파기를 구별한다", async () => {
  process.env.BETTER_AUTH_SECRET = randomUUID();
  const { reviewMessageReport, manageCase } = await import("./reports");
  const { messageCases } = await import("@/db/mobile-access");
  const { roomId, messageId } = await seed();
  const ctxId = randomUUID();
  await db.insert(messages).values({ id: ctxId, role: "user", roomId, content: "선택한 맥락" });
  await classifyRoom(db, roomId, false);
  await approveMessage(db, roomId, messageId, "책갈피");
  await approveMessage(db, roomId, ctxId, "선택한 맥락");
  const room = await readRoom(db, "A", roomId);
  const input = {
    target: { id: messageId, kind: "message", version: room!.messages.find((m) => m.id === messageId)!.version },
    selectedIds: [ctxId],
    reason: "personal_info",
    detail: "처리용 사본",
  } as const;
  const command = { ...input, selectedIds: [...input.selectedIds] };
  const preview = await reviewMessageReport(db, "A", command, { kind: "app" });
  assert.ok(preview && "previewProof" in preview);
  const send = { ...command, previewProof: preview.previewProof };
  assert.equal(await reviewMessageReport(db, "B", send, { kind: "app" }), null);
  assert.equal(await reviewMessageReport(db, "A", { ...send, selectedIds: [] }, { kind: "app" }), null);
  const [first, duplicate] = await Promise.all([1, 2].map(() => reviewMessageReport(db, "A", send, { kind: "app" })));
  assert.ok(first && "reportId" in first && duplicate && "reportId" in duplicate);
  assert.equal(first.reportId, duplicate.reportId);
  assert.notEqual(first.duplicated, duplicate.duplicated);
  const [{ sealed }] = await db.select().from(messageCases);
  assert.ok(sealed && !/선택한 맥락|책갈피|처리용 사본/.test(sealed));
  await db.update(messages).set({ content: "새 답변", editedAt: new Date() }).where(eq(messages.id, messageId));
  assert.equal(await reviewMessageReport(db, "A", send, { kind: "app" }), null);
  const web = { kind: "web", canSeeAdult: false } as const;
  const revised = await reviewMessageReport(db, "A", command, web);
  assert.ok(revised && "previewProof" in revised);
  const next = await reviewMessageReport(db, "A", { ...command, previewProof: revised.previewProof }, web);
  assert.ok(next && "reportId" in next && !next.duplicated);
  await db.delete(messages).where(eq(messages.id, ctxId));
  await db.insert(messages).values({ id: randomUUID(), roomId, role: "assistant", content: "신고 이후 추가" });
  assert.equal(await manageCase(db, "A", first.reportId, "claim"), null);
  assert.equal(await manageCase(db, "B", first.reportId, "read"), null);
  assert.equal(await manageCase(db, "B", first.reportId, "claim"), true);
  const { rotateEvidence } = await import("./reports");
  const { randomBytes } = await import("node:crypto");
  process.env.MOBILE_EVIDENCE_KEYS = JSON.stringify({ active: "v2", keys: { v2: randomBytes(32).toString("hex") } });
  assert.equal(await rotateEvidence(db, "A"), 0);
  assert.equal(await rotateEvidence(db, "B"), 2);
  assert.equal(await rotateEvidence(db, "B"), 0);
  const evidence = await manageCase(db, "B", first.reportId, "read");
  delete process.env.MOBILE_EVIDENCE_KEYS;
  assert.ok(evidence && evidence !== true);
  assert.deepEqual(
    evidence.items.map((item) => item.text),
    ["책갈피", "선택한 맥락"],
  );
  assert.equal(await manageCase(db, "B", first.reportId, "close"), true);
  assert.equal(await manageCase(db, "B", first.reportId, "read"), null);
  assert.equal((await db.select().from(messageCases).where(eq(messageCases.id, first.reportId)))[0].sealed, null);
});

async function studioFixture() {
  const { handleStudio } = await import("./studio");
  const { aiModels, categories } = await import("@/db/schema");
  await db.insert(categories).values({ id: "slice", name: "일상" }).onConflictDoNothing();
  await db.insert(aiModels).values({ id: "mock", name: "모의 모델" }).onConflictDoNothing();
  const id = randomUUID();
  const api = async (path: string, input?: unknown, who = "C") => {
    const request = new Request("https://local.invalid" + path, {
      method: input ? (path.endsWith("submissions") ? "POST" : "PUT") : "GET",
      body: input ? JSON.stringify(input) : undefined,
    });
    const res = await handleStudio(request, path, db, { realm: "dev", install, userId: who });
    assert.ok(res);
    return { status: res.status, ...(await res.json()) };
  };
  const data = {
    name: "나무의 그림자",
    description: "어느 늦은 오후",
    systemPrompt: "평온한 일상을 묘사한다",
    title: "첫 만남",
    situation: "가로수 길",
    firstMessage: "만나서 반가워요",
    tags: ["일상"],
    categoryId: "slice",
    recommendedModel: "mock",
  };
  const path = "/studio/drafts/" + id;
  return { api, data, id, path };
}

test("V13 제작 API는 연령과 본인확인, 입력 검사, 편집 충돌을 확인하고 검토 요청만 기록한다", async () => {
  const { characterDrafts, workVersions } = await import("@/db/schema");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  const { api, data, id, path } = await studioFixture();
  const command = { rev: 0, data };
  await saveVerifiedAge(db, "C", 14);
  assert.equal((await api(path, command)).error.code, "age_required");
  await saveVerifiedAge(db, "C", 18);
  assert.equal((await api(path, command)).error.code, "identity_required");
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  assert.equal((await api(path, { ...command, data: { ...data, description: "금지표식" } })).status, 422);
  assert.equal((await api(path, command)).data.rev, 1);
  assert.equal((await api(path)).data.visibility, "private");
  assert.equal((await api(path, command)).status, 409);
  assert.equal((await api(path, undefined, "B")).status, 404);
  const updated = await api(path, { rev: 1, data: { ...data, name: "다음 장면" } });
  assert.equal(updated.data.rev, 2);
  assert.equal((await api(path)).data.data.name, "다음 장면");
  assert.equal((await db.select().from(characterDrafts).where(eq(characterDrafts.characterId, id))).length, 2);
  const submit = { draftId: id, rev: 2, visibility: "public" };
  assert.equal((await api("/studio/submissions", submit)).data.state, "pending");
  assert.equal((await api("/studio/submissions", submit)).status, 409);
  assert.equal(await readWork(db, "C", id), null);
  const [version] = await db.select().from(workVersions).where(eq(workVersions.workId, id));
  assert.equal(await reviewWork(db, version.id, "approved"), false);
  await db.update(characters).set({ reviewStatus: "approved" }).where(eq(characters.id, id));
  assert.ok(await reviewWork(db, version.id, "approved"));
  const work = await readWork(db, "A", id);
  assert.equal(work?.title, "다음 장면");
  assert.doesNotMatch(JSON.stringify(work), /평온한 일상|trial\.svg/);
  const edited = (await api(path)).data;
  assert.equal(edited.editable, true);
  const changes = { rev: edited.rev, data: { ...data, name: "개정판" }, visibility: "link" };
  const saved = await api(path, changes);
  assert.equal(saved.status, 200);
  assert.equal((await api(path, changes)).status, 409);
  assert.equal((await readWork(db, "A", id))?.title, "다음 장면");
  const [before] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(before.name, "다음 장면");
  assert.equal(before.status, "published");
  assert.equal(before.visibility, "public");
  assert.equal(before.reviewStatus, "approved");
  assert.equal((await api(path)).data.visibility, "link");
  assert.equal((await api("/studio/submissions", { ...submit, rev: saved.data.rev })).status, 200);
  const [after] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(after.name, "개정판");
  assert.equal(after.visibility, "public");
  assert.equal((await api(path)).data.visibility, "public");
  assert.deepEqual(after.publishedAt, before.publishedAt);
  assert.equal((await readWork(db, "A", id))?.title, "다음 장면");
});

test("앱 초안의 공개 범위 선택은 비공개 상태로 보관하고 옛 화면의 재저장에도 유지한다", async () => {
  const { characterDrafts } = await import("@/db/schema");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  await saveVerifiedAge(db, "C", 18);
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  const { api, data, id, path } = await studioFixture();
  assert.equal((await api(path, { rev: 0, data, visibility: "private" })).status, 400);
  assert.equal((await api(path, { rev: 0, data: { ...data, visibility: "link" } })).status, 400);
  assert.equal((await api(path, { rev: 0, data, visibility: "link" })).data.rev, 1);
  const [owner] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(owner.visibility, "private");
  const [snapshot] = await db.select().from(characterDrafts).where(eq(characterDrafts.characterId, id));
  assert.equal(snapshot.data.visibility, "private");
  assert.equal((await api(path)).data.visibility, "link");
  assert.equal((await api(path, { rev: 1, data })).data.rev, 2);
  assert.equal((await api(path)).data.visibility, "link");
  assert.equal((await api(path, { rev: 2, data, visibility: "public" })).data.rev, 3);
  assert.equal((await api(path)).data.visibility, "public");
  assert.equal(await readWork(db, "A", id), null);
});

test("앱 제작의 게임·호감도는 모든 하위 문구와 수치를 검증하고 검토 대상 판에만 반영한다", async () => {
  const { characterDrafts, workVersions } = await import("@/db/schema");
  const { checkDraft, draftFromCharacter, draftFromUnknown } = await import("@/lib/validation/character");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  const { emptyGame } = await import("@/lib/validation/game");
  const { readAffinity, CONDITION_MAX } = await import("@/components/character-editor/simple-draft");
  await saveVerifiedAge(db, "C", 18);
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  const { api, data, id, path } = await studioFixture();
  const game = { ...emptyGame(), goal: "편지 배달", rules: "비밀편지는 사원에 도착할 때만 읽는다" };
  const affinity = { enabled: true, initial: 35, condition: "비밀편지를 읽으면 5 상승" };
  const put = (extra: object, rev = 0) => api(path, { rev, data: { ...data, ...extra } });

  for (const extra of [
    { game, affinity },
    { game: { ...game, xpPerLevel: 0 } },
    { affinity: { ...affinity, initial: 101 } },
    { affinity: { ...affinity, condition: "가".repeat(CONDITION_MAX + 1) } },
    { affinity: { ...affinity, template: "HTML" } },
    { chatSettings: { game } },
    { isAdult: true },
  ]) assert.equal((await put(extra)).status, 400);

  for (const extra of [
    { affinity: { ...affinity, condition: "판정보류" } },
    { affinity: { ...affinity, enabled: false, condition: "웹에서 충전" } },
    { game: { ...game, quest: { condition: "협력", reward: "https://example.invalid" } } },
    { game: { ...game, items: [{ ...game.items[0], hint: "금지표식" }] } },
    { game: { ...game, stats: [{ ...game.stats[0], name: "금지표식" }] } },
    { game: { ...game, rules: "외부 충전" } },
  ]) assert.equal((await put(extra)).status, 422);

  const submit = (rev: number) => api("/studio/submissions", { draftId: id, rev, visibility: "public" });
  const incomplete = { ...game, quest: { condition: "도착", reward: "" } };
  assert.equal((await put({ game: incomplete })).data.rev, 1);
  assert.equal((await submit(1)).status, 400);
  assert.equal((await put({ game }, 1)).data.rev, 2);
  assert.equal((await put({ affinity }, 2)).status, 400);
  assert.equal((await put({ name: "신전의 편지" }, 2)).data.rev, 3);
  assert.deepEqual((await api(path)).data.data.game, game);
  assert.equal((await api(path, undefined, "B")).status, 404);
  const catalog = (await api("/studio")).data;
  assert.equal(catalog.items.find((i: { draftId: string }) => i.draftId === id)?.type, "game");
  assert.doesNotMatch(JSON.stringify(catalog), /비밀편지/);
  assert.equal((await submit(3)).data.state, "pending");
  const [version] = await db.select().from(workVersions).where(eq(workVersions.workId, id));
  assert.equal(version.source.systemTemplate, "simulation");
  assert.deepEqual(version.source.chatSettings.game, game);
  assert.equal(version.source.chatSettings.statusWindow?.gameLimits?.xpPerLevel, game.xpPerLevel);
  assert.equal(await readWork(db, "A", id), null);
  await db.update(characters).set({ reviewStatus: "approved" }).where(eq(characters.id, id));
  assert.ok(await reviewWork(db, version.id, "approved"));
  const publicView = await readWork(db, "A", id);
  assert.equal(publicView?.title, "신전의 편지");
  assert.doesNotMatch(JSON.stringify(publicView), /비밀편지|chatSettings/);
  assert.equal((await put({ game: { ...game, xpPerLevel: 60 } }, 4)).data.rev, 5);
  const [active] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(active.chatSettings.game?.xpPerLevel, game.xpPerLevel);
  // 웹 수정 화면은 현재 등록본을, 저장 내역은 수정 중인 임시 저장본을 연다.
  const snapshots = await db.select().from(characterDrafts).where(eq(characterDrafts.characterId, id));
  const web = draftFromCharacter({ ...active, tags: data.tags });
  const staged = snapshots.map(row => draftFromUnknown(row.data)).find(d => d.chatSettings.game?.xpPerLevel === 60);
  assert.ok(staged);
  assert.equal(web.chatSettings.game?.xpPerLevel, game.xpPerLevel);
  for (const draft of [web, staged]) {
    assert.equal(draft.systemTemplate, "simulation");
    assert.equal(draft.chatSettings.statusWindow, undefined);
    assert.equal(checkDraft(draft, { publish: true }).ok, true);
  }

  const chat = await studioFixture();
  const saveChat = (rev: number, extra = {}) => chat.api(chat.path, { rev, data: { ...chat.data, ...extra } });
  assert.equal((await saveChat(0, { affinity })).data.rev, 1);
  assert.equal((await saveChat(1)).data.rev, 2);
  assert.deepEqual((await chat.api(chat.path)).data.data.affinity, affinity);
  const sent = await chat.api("/studio/submissions", { draftId: chat.id, rev: 2, visibility: "link" });
  assert.equal(sent.data.state, "pending");
  const [chatVersion] = await db.select().from(workVersions).where(eq(workVersions.workId, chat.id));
  assert.deepEqual(readAffinity({ statusWindow: chatVersion.source.chatSettings.statusWindow }), affinity);
  const [savedChat] = await db.select().from(characters).where(eq(characters.id, chat.id));
  assert.deepEqual(readAffinity(draftFromCharacter({ ...savedChat, tags: chat.data.tags }).chatSettings), affinity);
  const disabled = { ...affinity, enabled: false };
  assert.equal((await saveChat(3, { affinity: disabled })).data.rev, 4);
  assert.deepEqual((await chat.api(chat.path)).data.data.affinity, disabled);
});

test("V11 차단 해제 키와 웹 알림은 당사자에게만 적용된다", async () => {
  const { handleSafety } = await import("./safety");
  const { visibleNotification, notBlockedRoom } = await import("./blocks");
  const { notifications } = await import("@/db/schema");
  const { and } = await import("drizzle-orm");
  const { workId, roomId } = await seed();
  const call = async (path: string, method: string, userId = "A") => {
    const res = await handleSafety(new Request("https://local.invalid" + path, { method }), path, db, {
      userId,
      install,
    });
    assert.ok(res);
    return res.json();
  };
  const visible = async () => (await db.select().from(notifications).where(visibleNotification("A"))).length;
  const readable = async () =>
    (
      await db
        .select()
        .from(chatRooms)
        .where(and(eq(chatRooms.id, roomId), notBlockedRoom("A")))
    ).length;
  await db.insert(notifications).values(
    ["/character/" + workId, "/creator/C?tab=posts", "/chat/" + roomId, "/settings"].map((href) => ({
      userId: "A",
      type: "creator",
      title: "알림",
      href,
    })),
  );
  assert.equal(await visible(), 4);
  await call("/blocks/character/" + workId, "PUT");
  assert.equal(await visible(), 2);
  assert.equal(await readable(), 0);
  const list = (await call("/blocks", "GET")).data.items;
  assert.equal(list.length, 1);
  assert.ok(!JSON.stringify(list).includes(workId));
  assert.ok(list[0].name);
  await call("/blocks/character/" + list[0].ref, "DELETE", "B");
  assert.equal(await visible(), 2);
  await call("/blocks/character/" + list[0].ref, "DELETE", "A");
  assert.equal(await readable(), 1);
  await call("/blocks/user/C", "PUT");
  assert.equal(await visible(), 1);
  await setBlock(db, "A", "user", "C", false);
});

test("V06·13·14 미디어 동의와 예산, 중복 사용, 편집 후 폐기, 범위 재생을 실제 DB에서 확인한다", async () => {
  const { handleMedia } = await import("./media");
  const { aiBudgets, aiCalls, mobileInstalls, mobileSessions } = await import("@/db/schema");
  const { saveVerifiedAge, getConsents, setConsent } = await import("@/lib/mobile/auth/consent");
  const { roomId, messageId, workId } = await seed();
  await db.insert(mobileInstalls).values({ id: install, realm: "dev", platform: "ios", proofHash: randomUUID() });
  const familyId = randomUUID();
  const principal = {
    userId: "A",
    install,
    realm: "dev",
    platform: "ios",
    epoch: 0,
    build: 1,
    scope: "member",
    channel: "view",
    familyId,
  } as const;
  await db.insert(mobileSessions).values({
    id: familyId,
    userId: "A",
    install,
    realm: "dev",
    epoch: 0,
    build: 1,
    scope: "member",
    revokeHash: randomUUID(),
    expiresAt: new Date(Date.now() + 60000),
  });
  await classifyRoom(db, roomId, false);
  await approveMessage(db, roomId, messageId, "책갈피");
  await saveVerifiedAge(db, "A", 17);
  const version = (await readRoom(db, "A", roomId))!.messages[0].version;
  const choice = async (topic: "chat_memory" | "image" | "voice", action: "allow" | "revoke") => {
    const head = (await getConsents(db, "A")).find((h) => h.topic === topic)!;
    await setConsent(db, "A", topic, { action, manifestHash: head.manifestHash, rev: head.rev }, "view");
  };
  const generate = async (type: string, key: string = randomUUID()) => {
    const path = "/rooms/" + roomId + "/media";
    const res = await handleMedia(
      new Request("https://local.invalid" + path, {
        method: "POST",
        headers: { "idempotency-key": key },
        body: JSON.stringify({ type, messageId, version }),
      }),
      path,
      db,
      principal,
    );
    assert.ok(res);
    return { status: res.status, ...(await res.json()) };
  };
  const get = async (path: string, who = "A", range?: string) => {
    const res = await handleMedia(
      new Request("https://local.invalid" + path, { headers: range ? { range } : {} }),
      path,
      db,
      { ...principal, userId: who },
    );
    assert.ok(res);
    return res;
  };
  await choice("image", "allow");
  assert.equal((await generate("scene")).status, 403);
  assert.equal((await generate("voice")).status, 403);
  assert.equal((await db.select().from(aiCalls)).length, 0);
  await choice("chat_memory", "allow");
  const key = randomUUID();
  const [first, duplicate] = await Promise.all([generate("scene", key), generate("scene", key)]);
  assert.equal(first.status, 202);
  assert.equal(first.data.jobId, duplicate.data.jobId);
  assert.equal((await generate("scene")).data.jobId, first.data.jobId);
  assert.equal((await db.select().from(aiCalls)).length, 1);
  assert.equal((await generate("voice", key)).status, 409);
  const ref = (await (await get("/jobs/" + first.data.jobId)).json()).data.mediaRef;
  const image = "/media/" + ref;
  assert.equal((await get(image, "B")).status, 404);
  assert.equal((await get(image)).headers.get("content-type"), "image/png");
  assert.equal((await (await get("/rooms/" + roomId + "/album")).json()).data.items.length, 1);
  await choice("image", "revoke");
  assert.equal((await get(image)).status, 200);
  await choice("voice", "allow");
  await db.update(aiBudgets).set({ stopped: true });
  assert.equal((await generate("voice")).status, 503);
  await db.update(aiBudgets).set({ stopped: false });
  const voice = (await generate("voice")).data.jobId;
  const wav = (await (await get("/jobs/" + voice)).json()).data.mediaRef;
  const chunk = await get("/media/" + wav, "A", "bytes=0-3");
  assert.equal(chunk.status, 206);
  assert.equal(await chunk.text(), "RIFF");
  assert.equal((await get("/media/" + wav, "A", "bytes=30000-")).status, 416);
  await setBlock(db, "A", "character", workId, true);
  assert.equal((await get(image)).status, 404);
  await setBlock(db, "A", "character", workId, false);
  await db.update(messages).set({ content: "변경" }).where(eq(messages.id, messageId));
  assert.equal((await get(image)).status, 404);
  assert.equal((await get("/jobs/" + voice)).status, 404);
});

test("업로드 검사·키 교체·작품 승인과 차단을 표지 바이트 요청에도 적용한다", async (t) => {
  const { appCover, coverUrl, normalizeCover, webCover } = await import("./covers");
  const { sealMedia, unsealMedia } = await import("./media-live");
  const { MOBILE_POLICY } = await import("./works");
  const { mobileCovers } = await import("@/db/schema");
  const { default: sharp } = await import("sharp");
  const { randomBytes } = await import("node:crypto");
  const original = process.env.MOBILE_MEDIA_KEYS;
  t.after(() => {
    if (original) process.env.MOBILE_MEDIA_KEYS = original;
    else delete process.env.MOBILE_MEDIA_KEYS;
  });
  const keys = { a: randomBytes(32).toString("hex"), b: randomBytes(32).toString("hex") };
  const raw = await sharp({ create: { width: 256, height: 256, channels: 3, background: "#064363" } })
    .withMetadata()
    .png()
    .toBuffer();
  const bytes = await normalizeCover(raw);
  assert.equal((await sharp(bytes).metadata()).exif, undefined);
  await assert.rejects(normalizeCover(Buffer.from("<svg/>")));
  const id = randomUUID(),
    binding = { userId: "C", coverId: id, policy: MOBILE_POLICY };
  process.env.MOBILE_MEDIA_KEYS = JSON.stringify({ active: "a", keys });
  const sealed = sealMedia(binding, bytes);
  process.env.MOBILE_MEDIA_KEYS = JSON.stringify({ active: "b", keys });
  assert.deepEqual(unsealMedia(binding, sealed), bytes);
  assert.throws(() => unsealMedia({ ...binding, userId: "A" }, sealed));
  await db.insert(mobileCovers).values({ id, userId: "C", policy: MOBILE_POLICY, sealed });
  assert.equal((await appCover(db, id, "A")).status, 404);
  assert.equal((await appCover(db, id, "C")).status, 200);
  assert.equal((await webCover(db, id, null)).status, 404);
  const [work] = await db
    .insert(characters)
    .values({
      creatorId: "C",
      status: "published",
      name: "표지 확인",
      scenarios: [scenario],
      images: [{ id: "cover", url: coverUrl(id), emotion: "표지", code: "cover" }],
    })
    .returning();
  const version = await submitWork(db, "C", work.id);
  assert.equal((await appCover(db, id, "A", work.id)).status, 404);
  assert.ok(await reviewWork(db, version.id, "approved"));
  assert.equal((await appCover(db, id, "A", work.id)).status, 200);
  await setBlock(db, "A", "character", work.id, true);
  assert.equal((await appCover(db, id, "A", work.id)).status, 404);
  await db.update(characters).set({ isAdult: true }).where(eq(characters.id, work.id));
  assert.equal((await appCover(db, id, undefined, work.id)).status, 404);
  assert.equal((await webCover(db, id, null)).status, 404);
});

test("미디어 회수가 기존 지갑 묶음과 무료 한도를 한 번만 복원한다", async () => {
  const { grantPoints, spendPoints, getBalance } = await import("@/lib/points");
  const { recoverMobileMedia } = await import("./media");
  const { mediaPending, rateLimits } = await import("@/db/schema");
  const uid = "B";
  const balance = await getBalance(uid, db);
  await grantPoints(uid, 80, "admin", "복구 시험", {}, db);
  const spent = await spendPoints(uid, 50, "image", "복구 시험", {}, db);
  const key = randomUUID();
  await db.insert(rateLimits).values({ key, count: 1, resetAt: new Date(Date.now() + 60000) });
  await db
    .insert(mediaPending)
    .values({ jobId: randomUUID(), userId: uid, spent, counters: [key], expiresAt: new Date(0) });
  assert.equal(await recoverMobileMedia(db), 1);
  assert.equal(await recoverMobileMedia(db), 0);
  assert.equal(await getBalance(uid, db), balance + 80);
  const [counter] = await db.select().from(rateLimits).where(eq(rateLimits.key, key));
  assert.equal(counter.count, 0);
});

test("기존 자료는 검토 대기에 한 번만 들어가고 미판정 방과 기억을 공개하지 않는다", async () => {
  const { legacyCounts, stageLegacyWorks } = await import("./backfill");
  const [work] = await db
    .insert(characters)
    .values({
      creatorId: "C",
      status: "published",
      name: "이전 자료",
      scenarios: [scenario],
    })
    .returning();
  const [room] = await db
    .insert(chatRooms)
    .values({
      characterId: work.id,
      userId: "A",
      memoryBook: "미판정 기억",
    })
    .returning();
  const counts = await legacyCounts(db);
  assert.ok(counts.works > 0 && counts.unknown > 0 && counts.memory > 0);
  assert.ok(await stageLegacyWorks(db, "B"));
  assert.equal(await stageLegacyWorks(db, "B"), 0);
  assert.equal(await readWork(db, undefined, work.id), null);
  const { workVersions } = await import("@/db/schema");
  const [version] = await db.select().from(workVersions).where(eq(workVersions.workId, work.id));
  assert.ok(await reviewWork(db, version.id, "approved"));
  assert.equal(await readRoom(db, "A", room.id), null);
});

test("이미지 신고는 본인 화면의 장면 한 장에 묶이고 원본 삭제 후에도 담당자만 보며 종결 시 파기한다", async (t) => {
  const { reportInput, reviewMessageReport, manageCase, openCases } = await import("./reports");
  const { mediaJobs, mediaPayloads, messageCases, evidenceAudit } = await import("@/db/schema");
  const { sealMedia } = await import("./media-live");
  const { MOBILE_POLICY } = await import("./works");
  const { default: sharp } = await import("sharp");
  const { createHash, randomBytes } = await import("node:crypto");
  const original = process.env.MOBILE_MEDIA_KEYS;
  process.env.MOBILE_MEDIA_KEYS = JSON.stringify({ active: "k", keys: { k: randomBytes(32).toString("hex") } });
  process.env.BETTER_AUTH_SECRET ??= randomUUID();
  t.after(() => {
    if (original) process.env.MOBILE_MEDIA_KEYS = original;
    else delete process.env.MOBILE_MEDIA_KEYS;
  });
  const { roomId, messageId, workId } = await seed();
  await classifyRoom(db, roomId, false);
  await approveMessage(db, roomId, messageId, "책갈피");
  const room = await readRoom(db, "A", roomId);
  assert.ok(room);
  const ref = randomUUID();
  const [job] = await db
    .insert(mediaJobs)
    .values({
      roomId,
      messageId,
      userId: "A",
      kind: "scene",
      state: "done",
      mediaRef: ref,
      workVersion: room.versionId,
      version: room.messages[0].version,
      policy: MOBILE_POLICY,
    })
    .returning();
  const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#316593" } })
    .webp()
    .toBuffer();
  await db.insert(mediaPayloads).values({ jobId: job.id, sealed: sealMedia(job, bytes) });
  const target = { kind: "image" as const, id: ref, version: createHash("sha256").update(bytes).digest("hex") };
  const input = { target, selectedIds: [], reason: "copyright" as const };
  const app = { kind: "app" as const };
  assert.equal(reportInput.safeParse({ ...input, selectedIds: [messageId] }).success, false);
  assert.equal(await reviewMessageReport(db, "A", input, { kind: "web", canSeeAdult: true }), null);
  assert.equal(await reviewMessageReport(db, "B", input, app), null);
  assert.equal(
    await reviewMessageReport(db, "A", { ...input, target: { ...target, version: "0".repeat(64) } }, app),
    null,
  );
  const preview = await reviewMessageReport(db, "A", input, app);
  assert.ok(preview && "previewProof" in preview);
  assert.deepEqual(preview.items, []);
  const send = { ...input, previewProof: preview.previewProof };
  await setBlock(db, "A", "character", workId, true);
  assert.equal(await reviewMessageReport(db, "A", send, app), null);
  await setBlock(db, "A", "character", workId, false);
  assert.equal(await reviewMessageReport(db, "A", { ...send, reason: "spam" }, app), null);
  const first = await reviewMessageReport(db, "A", send, app);
  assert.ok(first && "reportId" in first && !first.duplicated);
  assert.deepEqual(await reviewMessageReport(db, "A", send, app), { ...first, duplicated: true });
  const id = first.reportId;
  assert.equal((await openCases(db, "B")).find((v) => v.id === id)?.image, true);
  await db.delete(messages).where(eq(messages.id, messageId));
  assert.equal(await reviewMessageReport(db, "A", send, app), null);
  assert.equal(await db.$count(mediaPayloads, eq(mediaPayloads.jobId, job.id)), 0);
  assert.equal(await manageCase(db, "B", id, "read"), null);
  assert.equal(await manageCase(db, "B", id, "claim"), true);
  assert.equal(await manageCase(db, "A", id, "read"), null);
  const evidence = await manageCase(db, "B", id, "read");
  assert.ok(evidence && evidence !== true);
  assert.deepEqual(evidence.items, []);
  assert.deepEqual(evidence.image, { format: "webp", bytes: bytes.toString("base64") });
  assert.ok(!JSON.stringify(evidence).includes("책갈피"));
  assert.equal(await manageCase(db, "B", id, "close"), true);
  assert.equal((await db.select().from(messageCases).where(eq(messageCases.id, id)))[0].sealed, null);
  assert.equal(await db.$count(evidenceAudit, eq(evidenceAudit.caseRef, id)), 3);
});

test("웹 복합 작품은 승인본에서 공개 소개만 수정하고 서식·장면·설정과 웹 수정 초안을 보호한다", async () => {
  const { handleStudio } = await import("./studio");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  const { characterDrafts, characterUpdates } = await import("@/db/schema");
  await saveVerifiedAge(db, "C", 20);
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  const principal = { userId: "C", install, realm: "dev" };
  const [work] = await db
    .insert(characters)
    .values({
      creatorId: "C",
      status: "published",
      name: "복합 작품",
      systemPrompt: "절대 반환하지 않는 비공개 설정",
      introDesign: { format: "html", source: "<p>서식 소개</p>" },
      description: "서식 소개",
      aiSummary: "요약",
      scenarios: [scenario, { ...scenario, id: "other" }],
      chatSettings: { prioritizeUserKeywords: true },
    })
    .returning();
  const v = await submitWork(db, "C", work.id);
  assert.ok(await reviewWork(db, v.id, "approved"));
  const list = await handleStudio(new Request("https://example.invalid/studio"), "/studio", db, principal);
  const item = (await list!.json()).data.webItems.find((r: { id: string }) => r.id === work.id);
  assert.equal(item.description, null);
  assert.doesNotMatch(JSON.stringify(item), /비공개 설정|서식 소개/);
  const path = "/studio/copy/" + work.id;
  const patch = async (extra = {}) => {
    const req = new Request("https://example.invalid" + path, {
      method: "PUT",
      body: JSON.stringify({ version: item.version, rev: item.rev, tagline: "두 번째 만남", ...extra }),
    });
    return (await handleStudio(req, path, db, principal))!.status;
  };
  assert.equal(await patch({ description: "덮어쓰기" }), 400);
  assert.equal(await patch({ scenarios: [] }), 400);
  const [draft] = await db
    .insert(characterDrafts)
    .values({ userId: "C", characterId: work.id, data: { _revision: true } })
    .returning();
  assert.equal(await patch(), 409);
  await db.delete(characterDrafts).where(eq(characterDrafts.id, draft.id));
  assert.equal(await patch(), 200);
  assert.equal(await patch(), 409);
  const [after] = await db.select().from(characters).where(eq(characters.id, work.id));
  assert.deepEqual(after, { ...work, tagline: "두 번째 만남", reviewStatus: "pending", updatedAt: after.updatedAt });
  const [update] = await db.select().from(characterUpdates).where(eq(characterUpdates.characterId, work.id));
  assert.deepEqual(update.fields, ["tagline"]);
});

test("제작 앱의 다중 시작·인물·로어북·단축어는 웹 수정, 구형 앱 재저장과 승인본에서 연결을 지킨다", async () => {
  const { workVersions } = await import("@/db/schema");
  const { checkDraft, draftFromCharacter, DEFAULT_MODEL_CONFIG } = await import("@/lib/validation/character");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  await saveVerifiedAge(db, "C", 18);
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  const { api, data, id, path } = await studioFixture();
  const lead = { ...scenario, title: data.title, situation: data.situation, firstMessage: data.firstMessage };
  const extra = {
    ...scenario, id: "harbor", title: "항구", situation: "배가 항구로 들어온다.", firstMessage: "종이 울렸어요.",
    date: "2일 오후", location: "선착장", playGuide: "배를 찾아라.", castIds: ["actor"], firstSpeakerId: "actor",
    recommendedPersonas: [{ name: "독자", description: "북부에서 온 여행가" }], replySuggestions: ["반가워요."],
  };
  const actor = {
    id: "actor", name: "이현", role: "항해사", aliases: ["선생님"], keywords: ["바다"],
    profile: "비밀 승선 명단", speech: "정중하다", relations: "소꿉친구", hideOnProfile: true, pinned: true,
  };
  const book = { id: "log", title: "기록", keywords: ["배"], content: "비밀 항로" };
  const command = { id: "summon", name: "배표", description: "배표 보기", instruction: "비밀 일정에 따라 작성한다." };
  const statusWindow = { enabled: true, fields: [{ id: "meter", label: "진행도", initial: "0", hint: "비밀 조건" }] };
  const extended = {
    ...data, scenarios: [lead, extra, { ...scenario, id: "ferry", title: "출항" }], cast: [actor],
    keywordBooks: [book], tagline: "다시 만난 항구", aiSummary: "비밀 과거", details: { jobs: ["기록관"] },
    systemTemplate: "simulation", nonCommercial: true, commands: [command], statusWindow, modelConfig: DEFAULT_MODEL_CONFIG,
    lorebookMax: 8, prioritizeUserKeywords: false,
  };
  const put = (patch: object, rev = 0) => api(path, { rev, data: { ...extended, ...patch } });
  for (const patch of [
    { scenarios: [lead, extra, extra] }, { scenarios: [] }, { scenarios: [...extended.scenarios, scenario] },
    { scenarios: [lead, { ...extra, firstSpeakerId: "other" }] }, { scenarios: [{ ...lead, title: "다른 첫 장면" }] },
    { scenarios: [lead, { ...extra, castIds: [actor.id, actor.id] }] },
    { keywordBooks: [book, book] }, { cast: [actor, { ...actor, id: "actor2" }] }, { cast: [{ ...actor, imageId: "other" }] },
    { commands: [{ ...command, template: "<i>test</i>", format: "custom" }] },
    { statusWindow: { ...statusWindow, buttons: [{ id: "b", commands: ["summon"] }] } },
    { statusWindow: { ...statusWindow, template: "<p>text</p>" } },
    { modelConfig: { ...DEFAULT_MODEL_CONFIG, models: [{ model: "unknown", outputLevel: 1, thinkingLevel: "low" }] } },
    { isAdult: true }, { worldId: randomUUID() },
  ]) assert.equal((await put(patch)).status, 400, JSON.stringify(patch));
  for (const patch of [
    { scenarios: [lead, { ...extra, playGuide: "금지표식" }] },
    { scenarios: [lead, { ...extra, recommendedPersonas: [{ name: "독자", description: "판정보류" }] }] },
    { scenarios: [lead, { ...extra, replySuggestions: ["웹에서 충전"] }] },
    { cast: [{ ...actor, aliases: ["금지표식"] }] }, { cast: [{ ...actor, speech: "https://example.test/" }] },
    { keywordBooks: [{ ...book, content: "외부 충전" }] }, { commands: [{ ...command, instruction: "/files/private.webp" }] },
    { statusWindow: { ...statusWindow, enabled: false, fields: [{ id: "a", label: "기분", hint: "금지표식" }] } },
    { aiSummary: "금지표식" }, { tagline: "https://example.test" }, { details: { jobs: ["금지표식"] } },
    { description: "금지", details: { info: "표식" } }, { tagline: "／api／private" },
  ]) assert.equal((await put(patch)).status, 422, JSON.stringify(patch));

  assert.equal((await put({})).data.rev, 1);
  const catalog = (await api("/studio")).data;
  const item = catalog.items.find((item: { draftId: string }) => item.draftId === id);
  assert.equal(item.lorebookCount, 1);
  assert.ok(Date.parse(item.updatedAt));
  assert.equal(catalog.models.find((m: { id: string }) => m.id === "mock").cost, 1);
  assert.doesNotMatch(JSON.stringify(catalog), /비밀 항로|비밀 승선|비밀 일정|비밀 조건/);
  assert.deepEqual((await api("/studio/lorebooks/" + id)).data.books, [book]);
  assert.equal((await api("/studio/lorebooks/" + id, undefined, "B")).status, 404);

  const old = { ...data, firstMessage: "수정한 첫 대사" };
  assert.equal((await api(path, { rev: 1, data: old })).data.rev, 2);
  const restored = (await api(path)).data.data;
  assert.deepEqual(restored.scenarios, [{ ...lead, firstMessage: old.firstMessage }, extra, extended.scenarios[2]]);
  assert.deepEqual(restored.cast, extended.cast);
  assert.deepEqual(restored.keywordBooks, [book]);
  assert.equal(restored.prioritizeUserKeywords, false);
  assert.equal((await api("/studio/submissions", { draftId: id, rev: 2, visibility: "public" })).status, 200);
  const [saved] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(saved.nonCommercial, true);
  assert.equal(saved.aiSummary, extended.aiSummary);
  assert.equal(saved.tagline, extended.tagline);
  assert.deepEqual(saved.details.jobs, extended.details.jobs);
  assert.equal(saved.chatSettings.lorebookMax, 8);
  assert.deepEqual(saved.chatSettings.commands, [command]);
  assert.deepEqual(saved.chatSettings.statusWindow, statusWindow);
  assert.equal(saved.scenarios[1].firstSpeakerId, actor.id);
  assert.deepEqual(saved.cast, [actor]);
  const web = draftFromCharacter({ ...saved, tags: data.tags });
  assert.equal(checkDraft(web, { publish: true }).ok, true);
  assert.equal(web.scenarios[1].replySuggestions[0], "반가워요.");
  assert.deepEqual(web.keywordBooks, [book]);
  assert.equal((await put({ nonCommercial: false }, 3)).status, 400);
  const [version] = await db.select().from(workVersions).where(eq(workVersions.workId, id));
  assert.deepEqual(version.source.scenarios, saved.scenarios);
  assert.deepEqual(version.source.cast, [actor]);
  assert.deepEqual(version.source.keywordBooks, [book]);
  assert.equal(await readWork(db, "A", id), null);
  await db.update(characters).set({ reviewStatus: "approved" }).where(eq(characters.id, id));
  assert.ok(await reviewWork(db, version.id, "approved"));
  const approved = await readWork(db, "A", id);
  assert.deepEqual(approved?.scenes, restored.scenarios.map((s: typeof scenario) => ({ key: s.id, label: s.title })));
  assert.doesNotMatch(JSON.stringify(approved), /비밀 승선|비밀 일정|비밀 항로|비밀 조건|비밀 과거/);
  assert.equal((await put({ keywordBooks: [], commands: [], modelConfig: undefined, statusWindow: undefined }, 3)).data.rev, 4);
  const cleared = (await api(path)).data.data;
  assert.deepEqual(cleared.keywordBooks, []);
  assert.deepEqual(cleared.commands, []);
  assert.equal(cleared.statusWindow, undefined);
  assert.equal(cleared.modelConfig, undefined);
  assert.deepEqual((await api("/studio/lorebooks/" + id)).data.books, []);
  const [original] = await db.select().from(characters).where(eq(characters.id, id));
  assert.deepEqual(original.keywordBooks, [book]);
});

test("웹 작품 로어북은 본인 소유의 승인한 일반 판에서만 읽고 미검토 수정과 부적합 항목을 제외한다", async () => {
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  for (const id of ["B", "C"]) {
    await saveVerifiedAge(db, id, 18);
    await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, id));
  }
  const { api } = await studioFixture();
  const book = { id: "paper", title: "기록", content: "비밀 항로", keywords: ["편지"] };
  const [work] = await db.insert(characters).values({
    creatorId: "C", status: "published", name: "밀물", scenarios: [scenario],
    keywordBooks: [book, { ...book, id: "hidden", content: "판정보류" }],
  }).returning();
  const path = "/studio/lorebooks/" + work.id;
  const version = await submitWork(db, "C", work.id);
  assert.equal((await api(path)).status, 404);
  assert.ok(await reviewWork(db, version.id, "approved"));
  assert.equal((await api(path, undefined, "B")).status, 404);
  const catalog = (await api("/studio")).data;
  assert.equal(catalog.webItems.find((v: { id: string }) => v.id === work.id).lorebookCount, 2);
  assert.doesNotMatch(JSON.stringify(catalog), /비밀 항로/);
  await db.update(characters).set({ keywordBooks: [{ ...book, content: "수정 중인 본문" }] }).where(eq(characters.id, work.id));
  assert.deepEqual((await api(path)).data.books, [book]);
  await db.update(characters).set({ isAdult: true }).where(eq(characters.id, work.id));
  assert.equal((await api(path)).status, 404);
});

test("제작용 삽화는 검사한 본인 파일만 받아 얼굴 구도와 인물을 보존하고, 승인한 공개 그림만 제공한다", async (t) => {
  const { randomBytes } = await import("node:crypto");
  const { mobileCovers, workVersions } = await import("@/db/schema");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  const { appCover, coverUrl, pruneCovers, webCover } = await import("./covers");
  const { sealMedia } = await import("./media-live");
  const { MOBILE_POLICY } = await import("./works");
  const original = process.env.MOBILE_MEDIA_KEYS;
  t.after(() => {
    if (original) process.env.MOBILE_MEDIA_KEYS = original;
    else delete process.env.MOBILE_MEDIA_KEYS;
  });
  process.env.MOBILE_MEDIA_KEYS = JSON.stringify({ active: "a", keys: { a: randomBytes(32).toString("hex") } });
  await saveVerifiedAge(db, "C", 18);
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  const { api, data, path, id } = await studioFixture();
  const file = async (userId = "C", policy = MOBILE_POLICY) => {
    const coverId = randomUUID();
    const sealed = sealMedia({ userId, policy, coverId }, Buffer.from(coverId));
    await db.insert(mobileCovers).values({ id: coverId, userId, policy, sealed, createdAt: new Date(0) });
    return coverId;
  };
  const coverId = await file();
  const picture = await file();
  const foreign = await file("B");
  const expired = await file("C", "old");
  const face = { x: 0.4, y: 0.5, zoom: 1.5 };
  const actor = { id: "captain", name: "장윤", imageId: "picture" };
  const asset = { id: "picture", coverId: picture, emotion: "미소", code: "joy", castId: actor.id, face };
  const input = { ...data, coverId, coverFace: face, assets: [asset], cast: [actor] };
  const update = (patch: object, rev = 0) => api(path, { rev, data: { ...input, ...patch } });

  for (const override of [
    { coverId: randomUUID() }, { coverId: foreign }, { coverId: expired }, { coverId },
    { face: { ...face, zoom: 100 } }, { castId: "other" }, { id: "cover" }, { code: "COVER" },
    { hidden: true }, { url: "https://example.invalid/image" },
  ]) assert.equal((await update({ assets: [{ ...asset, ...override }] })).status, 400, JSON.stringify(override));
  assert.equal((await update({ coverId: undefined })).status, 400);
  assert.equal((await update({ assets: [asset, { ...asset, id: "new", code: "different" }] })).status, 400);
  assert.equal((await update({ assets: [{ ...asset, emotion: "금지표식" }] })).status, 422);
  assert.equal((await update({})).data.rev, 1);
  assert.equal((await api(path, { rev: 1, data })).data.rev, 2);
  const restored = (await api(path)).data.data;
  assert.deepEqual(restored.assets, [asset]);
  assert.deepEqual(restored.coverFace, face);
  assert.equal((await appCover(db, picture, "A")).status, 404);
  assert.equal((await appCover(db, picture, "C")).status, 200);
  assert.equal((await webCover(db, picture, { id: "B", role: "admin" })).status, 200);
  assert.equal((await api("/studio/submissions", { rev: 2, visibility: "public", draftId: id })).status, 200);
  const [version] = await db.select().from(workVersions).where(eq(workVersions.workId, id));
  assert.equal(version.source.cast[0].imageId, asset.id);
  assert.deepEqual(version.source.images[0].face, face);
  const expected = { id: asset.id, emotion: asset.emotion, code: asset.code, castId: actor.id, face, url: coverUrl(picture) };
  assert.deepEqual(version.source.images[1], expected);
  assert.equal((await webCover(db, picture, null)).status, 404);
  assert.equal((await appCover(db, picture, "A", id)).status, 404);
  await db.update(characters).set({ reviewStatus: "approved" }).where(eq(characters.id, id));
  assert.ok(await reviewWork(db, version.id, "approved"));
  assert.equal((await webCover(db, picture, null)).status, 200);
  assert.equal(await (await appCover(db, picture, "A", id)).text(), picture);
  assert.equal((await appCover(db, picture, "A", randomUUID())).status, 404);

  const revised = await file();
  assert.equal((await update({ assets: [{ ...asset, coverId: revised }], coverFace: undefined }, 3)).data.rev, 4);
  assert.equal((await api(path)).data.data.coverFace, undefined);
  await pruneCovers(db);
  assert.equal((await appCover(db, foreign, "B")).status, 404);
  assert.equal((await appCover(db, revised, "C")).status, 200);
  assert.equal((await appCover(db, revised, "A", id)).status, 404);
  assert.equal((await appCover(db, picture, "A", id)).status, 200);
  assert.equal((await update({ coverId: undefined, coverFace: undefined, assets: [], cast: [] }, 4)).data.rev, 5);
  assert.equal((await api(path)).data.data.coverId, undefined);

  await db.update(characters).set({
    images: [version.source.images[0], { ...expected, hidden: true }],
  }).where(eq(characters.id, id));
  const hidden = await submitWork(db, "C", id);
  assert.ok(await reviewWork(db, hidden.id, "approved"));
  assert.equal((await webCover(db, picture, null)).status, 404);
  assert.equal((await appCover(db, picture, "A", id)).status, 404);
  assert.equal((await appCover(db, picture, "C")).status, 200);
});

test("본인 웹 승인판만 새 앱 초안으로 읽고, 원작과 저장 내역을 건드리거나 전용 설정을 넘기지 않는다", async () => {
  const { characterDrafts, workVersions } = await import("@/db/schema");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  const { mobileStudioData } = await import("@/lib/validation/mobile-studio");
  const { api, path: newPath } = await studioFixture();
  for (const who of ["B", "C"]) {
    await saveVerifiedAge(db, who, 20);
    await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, who));
  }
  const world = { name: "별의 땅", prompt: "연결 세계관 설정", keywordBooks: [] };
  const [linked] = await db.insert(worlds).values({ creatorId: "C", ...world, approved: world }).returning();
  const actor = {
    id: "lead", name: "이안", aliases: ["안"], keywords: ["도서관"], profile: "기관사", role: "승무원",
    speech: "정중하다", relations: "동료", hideOnProfile: true,
  };
  const book = { id: "station", title: "정류장", keywords: ["기차"], content: "노선도는 창구에 있다" };
  const command = { id: "map", name: "노선도", instruction: "역 이름을 나열한다", description: "노선 보기" };
  const statusWindow = { enabled: true, fields: [{ id: "city", label: "도시", initial: "서울" }] };
  const [work] = await db.insert(characters).values({
    creatorId: "C", status: "published", categoryId: "slice", name: "기찻길", recommendedModel: "mock",
    systemPrompt: "기차 여행을 안내한다", description: "승인된 소개", aiSummary: "기관사와의 만남",
    introDesign: { format: "html", source: "<p>원본 서식</p>" }, worldId: linked.id,
    isExclusive: true, nonCommercial: true, details: { jobs: ["기관사"] },
    coverImage: "/files/web-cover.webp",
    images: [{ id: "secret", url: "/files/web-hidden.webp", emotion: "숨은 삽화", hidden: true }],
    scenarios: [scenario, { ...scenario, id: "town", title: "마을", castIds: [actor.id], firstSpeakerId: actor.id }],
    cast: [{ ...actor, imageId: "secret" }], keywordBooks: [book],
    chatSettings: {
      commands: [command], statusWindow, prioritizeUserKeywords: true, lorebookMax: 7,
      modelConfig: { mode: "individual", outputLevel: 2, thinkingLevel: "mid",
        models: [{ model: "web-price", outputLevel: 2, thinkingLevel: "low" }] },
    },
  }).returning();
  const path = "/studio/import/" + work.id;
  const version = await submitWork(db, "C", work.id);
  assert.equal((await api(path)).status, 404);
  assert.ok(await reviewWork(db, version.id, "approved"));
  assert.equal((await api(path, undefined, "B")).status, 404);
  const imported = await api(path);
  assert.equal(imported.status, 200);
  assert.deepEqual(Object.keys(imported.data), ["data"]);
  const data = mobileStudioData.parse(imported.data.data);
  assert.equal(data.name, work.name);
  assert.equal(data.description, work.description);
  assert.equal(data.systemPrompt, work.systemPrompt);
  assert.equal(data.aiSummary, work.aiSummary);
  assert.equal(data.nonCommercial, true);
  assert.equal(data.categoryId, "slice");
  assert.equal(data.recommendedModel, "mock");
  assert.deepEqual(data.details?.jobs, ["기관사"]);
  assert.equal(data.scenarios?.[1].firstSpeakerId, actor.id);
  assert.deepEqual(data.scenarios?.[1].castIds, [actor.id]);
  assert.deepEqual(data.cast, [actor]);
  assert.deepEqual(data.keywordBooks, [book]);
  assert.deepEqual(data.commands, [command]);
  assert.deepEqual(data.statusWindow, statusWindow);
  assert.equal(data.lorebookMax, 7);
  assert.doesNotMatch(JSON.stringify(imported), /secret|files|숨은 삽화|세계관|원본 서식|web-price|modelConfig|isExclusive|worldId|visibility|imageId/);
  assert.deepEqual(await db.select().from(characterDrafts).where(eq(characterDrafts.characterId, work.id)), []);
  assert.equal((await api(newPath, { rev: 0, data })).status, 200);
  assert.equal((await api("/studio/drafts/" + work.id, { rev: 0, data })).status, 404);
  const [original] = await db.select().from(characters).where(eq(characters.id, work.id));
  assert.deepEqual(original, work);
  assert.equal((await db.select().from(workVersions).where(eq(workVersions.workId, work.id))).length, 1);

  const [revision] = await db.insert(characterDrafts).values({ userId: "C", characterId: work.id, data: { _revision: true } }).returning();
  assert.equal((await api(path)).status, 404);
  await db.delete(characterDrafts).where(eq(characterDrafts.id, revision.id));
  for (const change of [
    { systemPrompt: "미승인 수정본" }, { reviewStatus: "pending" }, { visibility: "private" }, { isAdult: true },
  ]) {
    await db.update(characters).set(change).where(eq(characters.id, work.id));
    assert.equal((await api(path)).status, 404);
    await db.update(characters).set({ isAdult: false, systemPrompt: work.systemPrompt, visibility: work.visibility,
      reviewStatus: "approved" }).where(eq(characters.id, work.id));
    if (change.isAdult || change.visibility) {
      // 등급 변경·비공개 전환은 DB에서 승인판을 회수한다. 원래 값으로 돌려도 재심사가 필요하다.
      assert.equal((await api(path)).status, 404);
      const next = await submitWork(db, "C", work.id);
      assert.ok(await reviewWork(db, next.id, "approved"));
    }
    assert.equal((await api(path)).status, 200);
  }
  await db.update(user).set({ creatorVerifiedAt: null, creatorVerificationDeferred: true }).where(eq(user.id, "C"));
  assert.equal((await api(path)).status, 404);
  await db.update(user).set({ creatorVerifiedAt: new Date(), creatorVerificationDeferred: false,
    suspendedUntil: new Date(Date.now() + 60_000) }).where(eq(user.id, "C"));
  assert.equal((await api(path)).status, 404);
  await db.update(user).set({ suspendedUntil: null }).where(eq(user.id, "C"));
  await saveVerifiedAge(db, "C", 14);
  assert.equal((await api(path)).status, 404);
  await saveVerifiedAge(db, "C", 20);
  assert.equal((await api(path)).status, 200);
  await submitWork(db, "C", work.id);
  assert.equal((await api(path)).status, 404);
});

test("승인한 웹 작품도 가져올 때 게임을 복원하고 HTML 상태창·외부 주소·위험 설정은 차단한다", async () => {
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
  const { emptyGame } = await import("@/lib/validation/game");
  const { api } = await studioFixture();
  await saveVerifiedAge(db, "C", 20);
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  const game = { ...emptyGame(), goal: "길을 찾는다" };
  const [work] = await db.insert(characters).values({
    creatorId: "C", status: "published", name: "등대", scenarios: [scenario], chatSettings: { game },
  }).returning();
  const read = async () => {
    const version = await submitWork(db, "C", work.id);
    assert.ok(await reviewWork(db, version.id, "approved"));
    return api("/studio/import/" + work.id);
  };
  assert.deepEqual((await read()).data.data.game, game);
  await db.update(characters).set({ chatSettings: {
    statusWindow: { enabled: true, template: "<p>HTML</p>", fields: [{ id: "test", label: "시간" }] },
  } }).where(eq(characters.id, work.id));
  assert.equal((await read()).status, 400);
  for (const systemPrompt of ["금지표식", "/files/hidden.webp", "https://example.invalid", "외부 충전"]) {
    await db.update(characters).set({ chatSettings: {}, systemPrompt }).where(eq(characters.id, work.id));
    const result = await read();
    assert.equal(result.status, 422);
    assert.equal(result.data, undefined);
  }
});

test("웹 공개 그림은 앱에서 판·소유자·바이트가 일치하는 검토 파일만 읽는다", async () => {
  const { catalog } = await import("./catalog");
  const { artKey, hashArt } = await import("./reviewed-art");
  const { appCover } = await import("./covers");
  const { appSettings } = await import("@/db/schema");
  const { storage } = await import("@/lib/storage");
  const sharp = (await import("sharp")).default;
  const files = storage();
  const key = "u/C/" + randomUUID() + ".png";
  const picture = await sharp({create:{width:192,height:200,channels:3,background:"white"}}).png().toBuffer();
  const {url} = await files.put(key, picture, "image/png");
  try {
    const [work] = await db.insert(characters).values({
      creatorId:"C", status:"published", name:"봄밤", description:"{{user}}의 편지", systemPrompt:"대외비",
      scenarios:[scenario], images:[{id:"poster",url,emotion:"봄",code:"first"}],
    }).returning();
    const v = await submitWork(db,"C",work.id);
    assert.ok(await reviewWork(db,v.id,"approved"));
    const get = async () => (await catalog(db,undefined,work.id))[0];
    assert.equal((await get()).coverId,null);
    const id=randomUUID();
    await db.insert(appSettings).values({key:artKey(v.id),value:[{id,urlHash:hashArt(url),sha256:hashArt(picture)}]});
    const card=await get();
    assert.equal(card.coverId,id);
    assert.equal(card.description,"당신의 편지");
    assert.deepEqual([card.official, card.exclusive, card.scenes[0].situation, card.scenes[0].firstMessage], [false, false, "도착", "안녕"]);
    assert.doesNotMatch(JSON.stringify(card), /대외비|\/files\/|creatorId|popularity|sha256/);
    const read = () => appCover(db,id,undefined,work.id);
    assert.equal((await read()).headers.get("content-type"),"image/webp");
    await setBlock(db,"A","character",work.id,true);
    assert.equal((await appCover(db,id,"A",work.id)).status,404);
    await files.put(key,Buffer.from("changed"),"image/png");
    assert.equal((await read()).status,404);
    await db.update(characters).set({visibility:"private"}).where(eq(characters.id,work.id));
    assert.equal(await get(),undefined);
    assert.equal((await read()).status,404);
  } finally {
    await files.remove([key]);
  }
});

test("앱 승인은 관리자가 고른 웹 그림의 지문만 그 판에 붙인다", async () => {
  const { catalog } = await import("./catalog");
  const { artKey } = await import("./reviewed-art");
  const { appCover, stampArt, webArt } = await import("./covers");
  const { appSettings } = await import("@/db/schema");
  const { storage } = await import("@/lib/storage");
  const sharp = (await import("sharp")).default;
  const files = storage();
  const picture = await sharp({ create: { width: 192, height: 200, channels: 3, background: "white" } }).png().toBuffer();
  const keys = ["u/C/", "u/C/", "u/C/", "u/C/", "u/B/"].map((dir) => dir + randomUUID() + ".png");
  const urls: string[] = [];
  for (const [i, key] of keys.entries()) urls.push((await files.put(key, i === 3 ? Buffer.from("broken") : picture, "image/png")).url);
  try {
    const [work] = await db.insert(characters).values({
      creatorId: "C", status: "published", name: "겨울밤", description: "편지", systemPrompt: "대외비", scenarios: [scenario],
      images: ["표지", "뺀 그림", "숨긴 그림", "깨진 그림", "남의 그림"].map((emotion, i) => ({
        id: "art" + i, url: urls[i], emotion, code: "c" + i, ...(i === 2 && { hidden: true }),
      })),
    }).returning();
    const v = await submitWork(db, "C", work.id);
    const [{ source }] = await db.select({ source: workVersions.source }).from(workVersions).where(eq(workVersions.id, v.id));
    assert.deepEqual(webArt(source).map((img) => img.id), ["art0", "art1", "art3"]);
    assert.deepEqual((await stampArt(source, ["art0", "art3"])).failed, ["깨진 그림"]);
    const { files: art, failed } = await stampArt(source, ["art0", "art2", "art4"]);
    assert.deepEqual([art.length, failed.length], [1, 0]);
    assert.ok(await reviewWork(db, v.id, "approved", "확인", undefined, art));
    const [card] = await catalog(db, undefined, work.id);
    assert.deepEqual(card.gallery, [art[0].id]);
    assert.equal((await appCover(db, art[0].id, undefined, work.id)).status, 200);

    // 원본이 바뀌어 적용되지 않은 승인은 그림도 남기지 않는다.
    const next = await submitWork(db, "C", work.id);
    await db.update(characters).set({ description: "바뀐 편지" }).where(eq(characters.id, work.id));
    assert.equal(await reviewWork(db, next.id, "approved", "확인", undefined, art), false);
    assert.equal((await db.select().from(appSettings).where(eq(appSettings.key, artKey(next.id)))).length, 0);
  } finally {
    await files.remove(keys);
  }
});
