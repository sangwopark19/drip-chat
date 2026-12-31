import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { approveMessage, reviewWork, submitWork } from "@/lib/access";
import { emptyGame } from "@/lib/validation/game";
import { storedChatSettings } from "@/app/(main)/character/stored-draft";
import { grantPass } from "@/lib/passes";
import { CONTINUE_STORY_TURN } from "@/lib/chat/memory-text";
import { mobileHistory } from "./memory-pass";
import {
  userPasses,
  characters,
  chatRooms,
  chatChargeReservations,
  deliveries,
  pointTransactions,
  messages,
  chatGenerations,
} from "@/db/schema";
import { getBalance } from "@/lib/points";
import { getConsents, setConsent } from "./auth/consent";
import { mobilePrincipal } from "./auth/session";
import { mobileRequest } from "./http";
import { startTurn, turnStatus } from "./turns";
import { patchAffinity } from "@/components/character-editor/simple-draft";
import { READER_WORD_SINCE } from "@/lib/reader-word";
import { currentStatusWindow } from "@/lib/status-window";
import { reserveCall, settleCall } from "./budget";
import { local, prepareLocal, reader, webFixture } from "../../../scripts/mobile/local";

for (const key of Object.keys(process.env))
  if (
    /^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|FIRSTPAY_|TOSS_|DISCORD_|NICE_|IDENTITY_|APPLE_|GOOGLE_|KAKAO_|FCM_|APNS_|AWS_|BETTER_AUTH_)/.test(
      key,
    )
  )
    delete process.env[key];
Object.assign(process.env, {
  PGLITE_DIR: "memory://",
  MOBILE_CONFIG: JSON.stringify(local),
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
});
const origin = "http://" + local.host;
const pending: Promise<unknown>[] = [];
let token = "",
  fixture: Awaited<ReturnType<typeof webFixture>>;
function request(path: string, body?: unknown, method = body ? "POST" : "GET", headers: Record<string, string> = {}) {
  return new Request(origin + "/api/mobile/v1" + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      host: local.host,
      "x-app-build": "1",
      "x-contract": "1",
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...headers,
    },
  });
}
async function call(path: string, body?: unknown, method?: string, headers?: Record<string, string>, status = 200) {
  const res = await mobileRequest(request(path, body, method, headers), (p) => pending.push(p));
  const json = await res.json();
  assert.equal(res.status, status, path + " " + json.error?.code);
  assert.equal(json.v, 1);
  return json.data;
}
before(async () => {
  await prepareLocal();
  fixture = await webFixture();
  // 독자를 부르는 말이 시작 시각으로 갈리므로, 돌리는 날짜와 무관하게 예전에 시작한 방으로 둔다.
  await db.update(chatRooms).set({ createdAt: new Date(READER_WORD_SINCE.getTime() - 1) }).where(eq(chatRooms.id, fixture.roomId));
  const guest = await call("/bootstrap", { platform: "ios", build: 1, nonce: randomUUID(), bridgeVersions: [1] });
  token = guest.access;
  const login = await call("/auth/email", { mode: "login", ...reader });
  token = login.access;
  await call("/me/age", { band: "19_plus", rev: 0 }, "PUT");
});
after(async () => {
  await Promise.all(pending);
  await closeDb();
});
test("기존 웹 방·기억 → 동의 → 생성 중 연결 종료 → 최근 복귀와 중복 전송, 메시지와 1회 차감", async () => {
  const { roomId, userId, anchor, memory } = fixture;
  const room = "/rooms/" + roomId;
  const data = await call(room);
  assert.equal(data.memory, memory);
  assert.deepEqual(data.opening, { title: "빗소리가 들리는 창가", situation: "", firstMessage: "오늘도 그 자리, 비워 뒀어요." });
  assert.equal(data.messages[1].id, anchor);
  assert.ok(!JSON.stringify(data).includes("PROFILE_PRIVATE"));
  await call(room + "/position", { messageId: anchor, offset: 14, seq: 0, readSeq: 0, foreground: false }, "PUT");
  const key = randomUUID(),
    headers = { "idempotency-key": key, accept: "text/event-stream" };
  const input = {
    generationId: "g-" + randomUUID(),
    kind: "submit",
    contextRev: 0,
    message: { id: randomUUID(), text: "우리 약속 기억해?" },
  };
  await call(room + "/turns", input, "POST", headers, 403);
  assert.equal(await getBalance(userId), 1000);
  const consent = (await getConsents(db, userId, "ios"))[0];
  await setConsent(db, userId, "chat_memory", { action: "allow", manifestHash: consent.manifestHash, rev: 0 }, "web");
  const stream = await mobileRequest(request(room + "/turns", input, "POST", headers), (p) => pending.push(p));
  assert.equal(stream.status, 200);
  const body = stream.body!.getReader();
  assert.match(new TextDecoder().decode((await body.read()).value), /accepted/);
  await body.cancel();
  assert.equal((await call("/rooms")).items[0].activeGeneration, input.generationId);
  assert.equal((await call(room + "/turns", input, "POST", headers, 202)).duplicate, true);
  await Promise.all(pending);
  await call(room + "/turns", { ...input, message: { ...input.message, text: "다른 요청" } }, "POST", headers, 409);
  const saved = await call(room),
    status = await call("/commands/" + key);
  assert.equal(status.status, "done");
  assert.equal(saved.messages.at(-1).id, status.messageId);
  assert.equal(saved.messages.length, 4);
  assert.ok(saved.messages.at(-1).text.includes(memory));
  assert.deepEqual(saved.position, { messageId: anchor, offset: 14, seq: 0 });
  assert.equal((await call("/rooms")).items[0].roomId, roomId);
  assert.equal((await db.select().from(messages).where(eq(messages.roomId, roomId))).length, 4);
  assert.equal(await getBalance(userId), 940);
  assert.equal(status.receipt.net, 60);
  assert.equal((await db.select().from(chatChargeReservations)).length, 0);
  assert.equal(
    (
      await db
        .select()
        .from(pointTransactions)
        .where(and(eq(pointTransactions.userId, userId), eq(pointTransactions.type, "chat")))
    ).length,
    1,
  );
});
test("분할 위험·보류·웹 철회는 잔액과 기억 복구, 새 메시지·알림 없음", async () => {
  const { userId, roomId } = fixture;
  const p = await mobilePrincipal(request("/me"), db, "dev");
  assert.ok(p);
  for (const kind of ["blocked", "held", "revoked"]) {
    const [room] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
    const generationId = "g-" + randomUUID();
    let checks = 0;
    const result = await startTurn(
      p,
      roomId,
      randomUUID(),
      {
        generationId,
        contextRev: room.eventSeq,
        kind: "submit",
        withImage: false,
        message: { id: randomUUID(), text: "다시 읽어 줄래?" },
      },
      randomBytes(32),
      {
        async *generate(prompt) {
          assert.equal(prompt.name, "나");
          assert.ok(!JSON.stringify(prompt).includes("PROFILE_PRIVATE"));
          if (kind === "revoked") {
            const consent = (await getConsents(db, userId, "ios"))[0];
            await setConsent(
              db,
              userId,
              "chat_memory",
              { action: "revoke", manifestHash: consent.manifestHash, rev: consent.rev },
              "web",
            );
            yield "안녕.";
          } else {
            yield kind === "blocked" ? "금지" : "판정";
            yield kind === "blocked" ? "표식" : "보류.";
          }
        },
        async check() {
          checks++;
          return false;
        },
      },
    );
    assert.equal((await result.complete)?.status, "failed");
    assert.equal(checks, kind === "held" ? 1 : 0);
    assert.equal((await db.select().from(chatGenerations).where(eq(chatGenerations.id, generationId)))[0].text, "");
    assert.equal(await getBalance(userId), 940);
    assert.equal((await db.select().from(messages)).length, 4);
    assert.equal((await db.select().from(deliveries)).length, 1);
  }
});
test("KST 월별 예산 경합, 정밀 재호출 제한과 미응답 보류", async () => {
  const q = { pool: "inspection", kind: "check", generation: "q", key: "q", upper: 9_999_600_000 } as const;
  const jan = new Date("2027-01-31T14:59:59Z");
  assert.ok(await reserveCall(q, jan));
  assert.equal(await reserveCall({ ...q, key: "q2", upper: 0 }, jan), false);
  const claim = (key: string) => reserveCall({ ...q, key, generation: key, upper: 300_000 }, jan);
  assert.equal((await Promise.all([claim("a"), claim("b")])).filter(Boolean).length, 1);
  assert.ok(await settleCall("q", q.upper));
  assert.ok(!(await settleCall("q", 0)));
  assert.ok(await reserveCall({ ...q, key: "feb", generation: "feb" }, new Date(+jan + 1000)));
  assert.ok(await reserveCall({ ...q, pool: "trial", kind: "image", key: "other", upper: 30_000_000_000 }, jan));
});
test("앱 알림에 원문 포함 없이 저장한 방으로 복귀하고 차단 후 같은 참조를 쓸 수 없다", async () => {
  const { workId, roomId } = fixture;
  await call("/preferences/push", { reply: true }, "PUT");
  await db.update(deliveries).set({ due: new Date(Date.now() - 1) });
  const { items } = await call("/inbox");
  assert.equal(items.length, 1);
  assert.deepEqual(Object.keys(items[0]).sort(), ["deliveryId", "kind"]);
  const target = { deliveryId: items[0].deliveryId };
  assert.equal((await call("/resolve", target)).roomId, roomId);
  await call("/blocks/character/" + workId, {}, "PUT");
  await call("/resolve", target, "POST", undefined, 404);
  assert.deepEqual((await call("/rooms")).items, []);
  const blocked = await call("/blocks");
  await call("/blocks/character/" + blocked.items[0].ref, undefined, "DELETE");
  assert.equal((await call("/rooms")).items[0].roomId, roomId);
});
test("재생성 실패는 원본과 비용을 보존하고 성공 시 같은 답변 ID와 웹 후보를 유지한다", async () => {
  const { userId, roomId } = fixture;
  const p = await mobilePrincipal(request("/me"), db, "dev");
  assert.ok(p);
  const c = (await getConsents(db, userId, "ios"))[0];
  await setConsent(db, userId, "chat_memory", { action: "allow", manifestHash: c.manifestHash, rev: c.rev }, "web");
  const path = "/rooms/" + roomId;
  const first = await call(path),
    prior = first.messages.at(-1);
  async function regenerate(text: string) {
    const cmd = await startTurn(
      p!,
      roomId,
      randomUUID(),
      {
        generationId: "g-" + randomUUID(),
        kind: "regenerate",
        target: prior.id,
        contextRev: (await call(path)).seq,
        withImage: false,
      },
      randomBytes(32),
      {
        async *generate() {
          yield text;
        },
        async check() {
          return false;
        },
      },
    );
    return cmd.complete;
  }
  assert.equal((await regenerate("금지표식"))?.status, "failed");
  assert.equal(await getBalance(userId), 940);
  assert.deepEqual((await call(path)).messages, first.messages);
  assert.equal((await regenerate("다음에 함께 읽자."))?.status, "done");
  const result = await call(path);
  assert.equal(result.messages.at(-1).id, prior.id);
  assert.equal(result.messages.length, first.messages.length);
  assert.equal(result.messages.at(-1).text, "다음에 함께 읽자.");
  assert.equal(await getBalance(userId), 880);
  const [saved] = await db.select().from(messages).where(eq(messages.id, prior.id));
  assert.deepEqual(saved.variants, [prior.text, "다음에 함께 읽자."]);
  assert.equal("variants" in result.messages.at(-1), false);
});

test("메모리+는 승인된 과거 발췌만 같은 방에서 참조하고 웹 확장 선택과 추가 차감을 건드리지 않는다", async () => {
  const { userId, roomId } = fixture;
  const p = await mobilePrincipal(request("/me"), db, "dev");
  assert.ok(p);
  const path = "/rooms/" + roomId;
  const enable = { enabled: true, webExtra: 0 };
  assert.deepEqual((await call(path)).memoryPlus, { enabled: false, active: false, webExtra: 0 });
  await call(path + "/memory", enable, "PUT", undefined, 409);
  const pass = await grantPass(userId, "memory-plus-30", null);
  await db.update(chatRooms).set({ memoryChunks: 10 }).where(eq(chatRooms.id, roomId));
  await call(path + "/memory", enable, "PUT", undefined, 409);
  const webExtra = (await call(path)).memoryPlus.webExtra;
  assert.equal(webExtra, 10);
  await call(path + "/memory", { ...enable, webExtra }, "PUT");
  const now = Date.now();
  const lines = await db
    .insert(messages)
    .values(
      Array.from({ length: 22 }, (_, i) => ({
        id: randomUUID(),
        roomId,
        role: i % 2 ? "assistant" : "user",
        content:
          i === 0 ? "분홍 우산은 북쪽 도서관에 맡겼어." : i === 1 ? "분홍 우산은 비공개였어." : "산책을 했어. " + i,
        createdAt: new Date(now - 200000 + i),
      })),
    )
    .returning();
  for (const [i, line] of lines.entries())
    if (i !== 1) assert.ok(await approveMessage(db, roomId, line.id, line.content));
  const balance = await getBalance(userId);
  let observed = "";
  const result = await startTurn(
    p,
    roomId,
    randomUUID(),
    {
      generationId: "g-" + randomUUID(),
      kind: "submit",
      contextRev: (await call(path)).seq,
      message: { id: randomUUID(), text: "분홍 우산은 어디에 맡겨 두었는지 기억해?" },
      withImage: false,
    },
    randomBytes(32),
    {
      async *generate(input) {
        observed = JSON.stringify(input.history);
        yield "도서관에서 만나자.";
      },
      async check() {
        return false;
      },
    },
  );
  assert.equal((await result.complete)?.status, "done");
  assert.match(observed, /북쪽 도서관/);
  assert.doesNotMatch(observed, /비공개였어/);
  assert.equal(await getBalance(userId), balance - 60);
  for (const state of [
    { refundHeld: true },
    { refundHeld: false, startsAt: new Date(now + 86400000) },
    { startsAt: new Date(now - 86400000), expiresAt: new Date(now - 1) },
    { expiresAt: new Date(now + 86400000), canceledAt: new Date(now) },
  ]) {
    await db.update(userPasses).set(state).where(eq(userPasses.id, pass.id));
    assert.deepEqual((await call(path)).memoryPlus, { enabled: true, active: false, webExtra });
    await call(path + "/memory", { enabled: true, webExtra }, "PUT", undefined, 409);
  }
  await call(path + "/memory", { enabled: false, webExtra }, "PUT");
  assert.deepEqual((await call(path)).memoryPlus, { enabled: false, active: false, webExtra });
});

test("최근 20개와 별도로 세부기억 5개만 사용하고 보류 문구·추가 필드는 보내지 않는다", () => {
  const recent = Array.from({ length: 20 }, () => ({ role: "assistant", text: "오늘의 이야기" }));
  const older = Array.from({ length: 8 }, (_, i) => ({ role: "user", text: "우산 " + i, extra: "금지표식" }));
  const all = [...older, { role: "assistant", text: "우산 판정보류" }, ...recent];
  assert.deepEqual(mobileHistory(all, "우산", false), recent);
  const selected = mobileHistory(all, "우산", true);
  assert.deepEqual(
    selected.slice(0, -20),
    older.slice(-5).map(({ role, text }) => ({ role, text })),
  );
  assert.deepEqual(selected.slice(-20), recent);
  assert.deepEqual(mobileHistory(all, "운동화", true), recent);
});

test("이어 쓰기는 긴 이전 질문 대신 직전 장면의 세부기억을 찾는다", () => {
  const user = { role: "user", text: "우산 보관소가 어디에 있는지 궁금해" };
  const scene = { role: "assistant", text: "기차역 시계가 보였다." };
  const old = [{ role: "assistant", text: "우산 보관소" }, { role: "user", text: "기차역 약속" }];
  const lines = [...old, ...Array.from({ length: 18 }, () => ({ role: "assistant", text: "다음 날" })), user, scene];
  assert.deepEqual(mobileHistory(lines, CONTINUE_STORY_TURN, true).slice(0, -20), [old[1]]);
  assert.deepEqual(mobileHistory(lines, "", true).slice(0, -20), [old[0]]);
});

test("게임은 승인된 규칙과 현재 값만 모델에 주고 독자에게는 검사된 수치만 돌려준다", async () => {
  const { roomId, workId } = fixture;
  const p = await mobilePrincipal(request("/me"), db, "dev");
  assert.ok(p);
  const path = "/rooms/" + roomId;
  const save = async (rules: string) => {
    const [work] = await db.update(characters).set({
      systemTemplate: "simulation",
      chatSettings: storedChatSettings({ game: { ...emptyGame(), rules } }),
    }).where(eq(characters.id, workId)).returning({ creator: characters.creatorId });
    return submitWork(db, work.creator, workId);
  };
  const first = await save("승인 규칙으로 책갈피를 찾으면 경험치 20을 준다.");
  assert.ok(await reviewWork(db, first.id, "approved"));
  await save("검토 전 규칙은 꺼내면 안 된다.");
  const viewed = await call(path);
  assert.doesNotMatch(JSON.stringify(viewed), /승인 규칙|검토 전 규칙/);
  const initial = { gameLevel: "1", gameXp: "0", gameStat0: "100", gameItem0: "1" };
  assert.deepEqual(viewed.statusWindow.values, initial);
  assert.deepEqual(viewed.statusWindow.display.fields.map((field: { hint: string }) => field.hint), ["", "", "", ""]);
  const balance = await getBalance(fixture.userId);
  let observed = "", status = "", partial = "";
  const generationId = "g-" + randomUUID();
  const turn = await startTurn(
    p, roomId, randomUUID(),
    {
      generationId, kind: "submit", contextRev: viewed.seq, withImage: false,
      message: { id: randomUUID(), text: "책갈피를 찾아본다." },
    },
    randomBytes(32),
    {
      async *generate(input) {
        observed = input.work ?? "";
        status = input.status?.current ?? "";
        yield "책장에 걸린 리본이 보인다.\n<h";
        yield 'ud 경험치="100" 체력="80" ';
        partial = (await turnStatus(fixture.userId, roomId, generationId, "ios"))?.text ?? "";
        yield '회복약="0" 레벨="800" 추가값="숨긴 정보"/>';
      },
      async check() { return false; },
    },
  );
  const done = await turn.complete;
  assert.equal(done?.status, "done");
  assert.match(observed, /승인 규칙/);
  assert.doesNotMatch(observed, /검토 전 규칙/);
  assert.match(status, /경험치="0"/);
  assert.equal(partial.trimEnd(), "책장에 걸린 리본이 보인다.");
  const saved = await call(path);
  assert.doesNotMatch(JSON.stringify(saved), /승인 규칙|검토 전 규칙|위험한 행동|숨긴 정보|<hud/);
  assert.equal(saved.messages.at(-1).text, partial.trimEnd());
  assert.deepEqual(saved.statusWindow.values, { gameLevel: "2", gameXp: "100", gameStat0: "80", gameItem0: "0" });
  const [row] = await db.select().from(messages).where(eq(messages.id, saved.messages.at(-1).id));
  assert.doesNotMatch(row.content, /숨긴 정보/);
  assert.deepEqual(currentStatusWindow(saved.statusWindow.display, [row.content]), saved.statusWindow.values);
  assert.equal(done.receipt?.net, 60);
  assert.equal(await getBalance(fixture.userId), balance - 60);

  let before = "", history = "";
  const resend = await startTurn(
    p, roomId, randomUUID(),
    {
      generationId: "g-" + randomUUID(), kind: "regenerate", contextRev: saved.seq, withImage: false,
      target: saved.messages.at(-1).id,
    },
    randomBytes(32),
    {
      async *generate(input) {
        before = input.status?.current ?? "";
        history = JSON.stringify(input.history);
        yield '리본을 보관했다.\n<hud 경험치="35"/>';
      },
      async check() { return false; },
    },
  );
  assert.equal((await resend.complete)?.status, "done");
  assert.equal(before, status);
  assert.doesNotMatch(history, /<hud|리본이 보인다/);
  const changed = await call(path);
  assert.deepEqual(changed.statusWindow.values, { ...initial, gameXp: "35" });
  const next = await startTurn(
    p, roomId, randomUUID(),
    { generationId: "g-" + randomUUID(), kind: "continue", contextRev: changed.seq, withImage: false },
    randomBytes(32),
    {
      async *generate(input) {
        before = input.status?.current ?? "";
        history = JSON.stringify(input.history);
        yield '다음 책을 꺼냈다.\n<hud 경험치="99"';
      },
      async check() { return false; },
    },
  );
  assert.equal((await next.complete)?.status, "done");
  assert.match(before, /경험치="35"/);
  assert.match(history, /리본을 보관했다/);
  assert.doesNotMatch(history, /<hud/);
  const again = await call(path);
  assert.deepEqual(again.statusWindow.values, changed.statusWindow.values);
  assert.equal(again.messages.at(-1).text.trim(), "다음 책을 꺼냈다.");
  assert.doesNotMatch(JSON.stringify(again), /<hud/);
});

test("간편 호감도는 감정과 숫자만 복원하고 보류된 답변과 미검증 이력은 제외한다", async () => {
  const { roomId, workId, userId } = fixture;
  const p = await mobilePrincipal(request("/me"), db, "dev");
  assert.ok(p);
  const path = "/rooms/" + roomId;
  const settings = patchAffinity({}, { enabled: true, initial: 32, condition: "비공개 조건으로만 변경" });
  const [work] = await db.update(characters).set({
    chatSettings: storedChatSettings(settings),
  }).where(eq(characters.id, workId)).returning({ creator: characters.creatorId });
  const version = await submitWork(db, work.creator, workId);
  assert.ok(await reviewWork(db, version.id, "approved"));
  const viewed = await call(path);
  assert.deepEqual(viewed.statusWindow.values, { affinity: "32", mood: "평온" });
  assert.doesNotMatch(JSON.stringify(viewed), /비공개 조건|<hud/);
  let observed = "";
  async function reply(text: string) {
    const turn = await startTurn(
      p!, roomId, randomUUID(),
      { generationId: "g-" + randomUUID(), kind: "continue", contextRev: (await call(path)).seq, withImage: false },
      randomBytes(32),
      {
        async *generate(input) {
          observed = input.status?.rule ?? "";
          yield text;
        },
        async check() { return false; },
      },
    );
    return turn.complete;
  }
  assert.equal((await reply('기다렸어.\n<hud 호감도="35" 감정="기쁨"/>'))?.status, "done");
  assert.match(observed, /비공개 조건/);
  const values = { affinity: "35", mood: "기쁨" };
  assert.deepEqual((await call(path)).statusWindow.values, values);
  const balance = await getBalance(userId);
  assert.equal((await reply('금지표식.\n<hud 호감도="66" 감정="슬픔"/>'))?.status, "failed");
  assert.equal((await reply('반가워.\n<hud 호감도="66" 감정="금지표식"/>'))?.status, "failed");
  assert.equal(await getBalance(userId), balance);
  const [approved] = await db.insert(messages).values({
    id: randomUUID(), roomId, role: "assistant", content: '다시 보자.\n<hud 호감도="12345" 감정="비공개 조건"/>',
  }).returning();
  assert.ok(await approveMessage(db, roomId, approved.id, approved.content));
  await db.insert(messages).values({ id: randomUUID(), roomId, role: "assistant", content: '몰래 바꿔.\n<hud 호감도="88" 감정="놀람"/>' });
  const read = await call(path);
  assert.deepEqual(read.statusWindow.values, values);
  assert.doesNotMatch(JSON.stringify(read), /비공개 조건|몰래 바꿔|<hud/);
});

test("선택한 장면과 발동한 설정은 앱 채팅에만 적용하고 공개 항목·안전한 상태값만 독자에게 돌려준다", async () => {
  const { roomId, workId, userId } = fixture;
  const path = "/rooms/" + roomId;
  const p = await mobilePrincipal(request("/me"), db, "dev");
  assert.ok(p);
  const [work] = await db.select().from(characters).where(eq(characters.id, workId));
  const cast = [{
    id: "actor", name: "도윤", aliases: ["두리"], keywords: [], role: "주인",
    profile: "인물 설정 원본", speech: "차분한 말투", relations: "고객과 점주",
  }];
  const start = { ...work.scenarios[0], firstSpeakerId: "actor", castIds: ["actor"], location: "창가", playGuide: "책을 찾으세요." };
  const command = { id: "secretcmd", name: "서가", description: "책 고르기", instruction: "서가 순서대로 세 권을 추천한다." };
  const [approved] = await db.update(characters).set({
    systemPrompt: "책방 비밀 규칙", systemTemplate: "default", cast,
    scenarios: [{ ...start, id: "other", firstMessage: "다른 장면 원본" }, start],
    keywordBooks: [
      { id: "red", keywords: ["붉은책"], content: "발동한 로어북" },
      { id: "blue", keywords: ["파란책"], content: "미발동 로어북" },
    ],
    chatSettings: {
      commands: [command],
      statusWindow: { enabled: true, fields: [
        { id: "place", label: "장소", source: "location", hint: "상태창 비밀 지시" },
        { id: "score", label: "포인트", initial: "4" },
      ] },
    },
  }).where(eq(characters.id, workId)).returning();
  const version = await submitWork(db, work.creatorId, workId);
  assert.ok(await reviewWork(db, version.id, "approved"));
  await db.update(characters).set({ systemPrompt: "미승인 설정 원본", cast: [] }).where(eq(characters.id, workId));
  await submitWork(db, work.creatorId, workId);
  const view = await call(path);
  assert.equal(view.opening.speaker, "도윤");
  assert.equal(view.opening.playGuide, "책을 찾으세요.");
  assert.deepEqual(view.commands, [{ id: "command0", name: "서가", description: "책 고르기" }]);
  assert.deepEqual(view.statusWindow.values, { field0: "창가", field1: "4" });
  assert.doesNotMatch(JSON.stringify(view), /비밀|차분한 말투|고객과 점주|원본|두리|secretcmd|로어북|세 권/);
  const balance = await getBalance(userId);
  const userMessage = { id: randomUUID(), text: "/서가 도윤, 붉은책이 있나요?" };
  let prompt = "", text = "";
  const result = await startTurn(p, roomId, randomUUID(), {
    generationId: "g-" + randomUUID(), kind: "submit", contextRev: view.seq, withImage: false, message: userMessage,
  }, randomBytes(32), {
    async *generate(input) {
      prompt = JSON.stringify(input);
      text = input.text;
      yield '@도윤@ "여기요."\n<hud 장소="계산대" 포인트="5"/>';
    },
    async check() { return false; },
  });
  assert.equal((await result.complete)?.status, "done");
  assert.equal(text, "도윤, 붉은책이 있나요?");
  for (const secret of ["책방 비밀 규칙", "인물 설정 원본", "세 권", "발동한 로어북", "상태창 비밀 지시"]) {
    assert.ok(prompt.includes(secret));
  }
  assert.doesNotMatch(prompt, /미승인|다른 장면|미발동|PROFILE_PRIVATE|secretcmd/);
  const [row] = await db.select().from(messages).where(eq(messages.id, userMessage.id));
  assert.deepEqual(row.meta.command, { id: command.id, name: command.name });
  const saved = await call(path);
  assert.deepEqual(saved.statusWindow.values, { field0: "계산대", field1: "5" });
  assert.equal(saved.messages.at(-1).text, '@도윤@ "여기요."');
  assert.doesNotMatch(JSON.stringify(saved), /비밀|차분한 말투|고객과 점주|원본|두리|secretcmd|로어북|세 권|<hud/);
  assert.equal(await getBalance(userId), balance - 60);
  await db.update(characters).set({ scenarios: work.scenarios, cast: [], systemPrompt: work.systemPrompt,
    keywordBooks: work.keywordBooks, chatSettings: work.chatSettings }).where(eq(characters.id, approved.id));
});

test("앱의 첫 장면은 키가 일치하는 승인본의 공개 평문만 실제 호칭으로 보여 준다", async () => {
  const { roomId, workId } = fixture;
  const path = "/rooms/" + roomId;
  const [work] = await db.select().from(characters).where(eq(characters.id, workId));
  const selected = {
    ...work.scenarios[0], title: "첫 만남", situation: "{{user}}의 책이 있다.",
    firstMessage: "{{char}}에서 왔습니다.", playGuide: "{{user}}의 책을 찾아보세요.",
    replySuggestions: ["함께 찾아요.", "금지표식", "판정보류", "/files/u/hidden", "<a>표시 금지</a>"],
  };
  async function submit(situation: string, approve = true, id = selected.id) {
    await db.update(characters).set({
      scenarios: [{ ...selected, id: "other", situation: "표시 금지" }, { ...selected, id, situation }],
    }).where(eq(characters.id, workId));
    const version = await submitWork(db, work.creatorId, workId);
    if (approve) assert.ok(await reviewWork(db, version.id, "approved"));
  }
  await submit(selected.situation);
  await submit("직전 수정 미승인", false);
  const view = await call(path);
  assert.deepEqual(view.opening, {
    title: selected.title, situation: "나의 책이 있다.", firstMessage: "토요일의 책방에서 왔습니다.",
    playGuide: "나의 책을 찾아보세요.", replySuggestions: ["함께 찾아요."],
  });
  assert.doesNotMatch(JSON.stringify(view), /직전 수정 미승인|표시 금지|PROFILE_PRIVATE/);
  // 기준 시각 뒤에 시작한 이야기는 웹처럼 '당신'으로 부른다.
  const since = { createdAt: READER_WORD_SINCE };
  const [room] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
  const lines = await db.select().from(messages).where(eq(messages.roomId, roomId));
  await db.update(chatRooms).set(since).where(eq(chatRooms.id, roomId));
  await db.update(messages).set(since).where(eq(messages.roomId, roomId));
  assert.equal((await call(path)).opening.situation, "당신의 책이 있다.");
  await db.update(chatRooms).set({ createdAt: room.createdAt }).where(eq(chatRooms.id, roomId));
  for (const line of lines) await db.update(messages).set({ createdAt: line.createdAt }).where(eq(messages.id, line.id));
  for (const text of ["금지표식", "판정보류", "/files/u/hidden", "<a>mac</a>"]) {
    await submit(text);
    assert.equal((await call(path)).opening, undefined);
  }
  await submit("다른 시작 장면", true, "new");
  assert.equal((await call(path)).opening, undefined);
});
