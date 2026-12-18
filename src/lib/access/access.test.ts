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

test("V13 제작 API는 연령과 본인확인, 입력 검사, 편집 충돌을 확인하고 검토 요청만 기록한다", async () => {
  const { handleStudio } = await import("./studio");
  const { aiModels, categories, characterDrafts, workVersions } = await import("@/db/schema");
  const { saveVerifiedAge } = await import("@/lib/mobile/auth/consent");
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
  const command = { rev: 0, data };
  await saveVerifiedAge(db, "C", 14);
  assert.equal((await api(path, command)).error.code, "age_required");
  await saveVerifiedAge(db, "C", 18);
  assert.equal((await api(path, command)).error.code, "identity_required");
  await db.update(user).set({ creatorVerifiedAt: new Date() }).where(eq(user.id, "C"));
  assert.equal((await api(path, { ...command, data: { ...data, description: "금지표식" } })).status, 422);
  assert.equal((await api(path, command)).data.rev, 1);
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
  const changes = { rev: edited.rev, data: { ...data, name: "개정판" } };
  const saved = await api(path, changes);
  assert.equal(saved.status, 200);
  assert.equal((await api(path, changes)).status, 409);
  assert.equal((await readWork(db, "A", id))?.title, "다음 장면");
  const [before] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(before.name, "다음 장면");
  assert.equal(before.status, "published");
  assert.equal((await api("/studio/submissions", { ...submit, rev: saved.data.rev })).status, 200);
  const [after] = await db.select().from(characters).where(eq(characters.id, id));
  assert.equal(after.name, "개정판");
  assert.deepEqual(after.publishedAt, before.publishedAt);
  assert.equal((await readWork(db, "A", id))?.title, "다음 장면");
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
