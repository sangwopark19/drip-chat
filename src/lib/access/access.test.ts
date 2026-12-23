import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "@/db";
import { characters, chatGenerations, chatRooms, messages, user, worlds } from "@/db/schema";
import {
  approveMemory,
  approveMessage,
  authorizeRoom,
  classifyRoom,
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
  await db.update(messages).set({ content: "수정" }).where(eq(messages.id, messageId));
  const changed = await readRoom(db, "A", roomId, install);
  assert.deepEqual(changed?.messages, []);
  assert.equal(changed?.memory, "");
  assert.equal(changed?.position, null);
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
  assert.equal((await post("/rooms", input, "B")).status, 410);
  assert.equal((await post("/rooms", { ...input, alias: "다른 호칭" }, "A")).status, 409);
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
