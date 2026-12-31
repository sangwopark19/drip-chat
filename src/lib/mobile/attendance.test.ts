import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { attendance, readerWallet } from "@areun/mobile-contracts";
import { closeDb, db } from "@/db";
import { aiModels, chatGenerations, chatRooms, checkIns, freeReplyUses, messages, pointLots, pointTransactions, user } from "@/db/schema";
import { recordAttendance } from "@/lib/attendance";
import { freeRepliesUsed, takeFreeReply } from "@/lib/free-replies";
import { getBalance, grantPoints, kstDay } from "@/lib/points";
import { setSetting } from "@/lib/settings";
import { chatModelAllowed, chatModelId } from "./ai-policy";
import { getConsents, setConsent } from "./auth/consent";
import { mobilePrincipal } from "./auth/session";
import { mobileRequest } from "./http";
import { startTurn, type LocalProvider } from "./turns";
import { local, prepareLocal, reader, webFixture } from "../../../scripts/mobile/local";

for (const key of Object.keys(process.env))
  if (/^(DATABASE_|VERCEL|STORAGE_|SUPABASE_|S3_|R2_|VENICE_|OPENAI_|RESEND_|MAIL_|MOBILE_|BETTER_AUTH_)/.test(key)) delete process.env[key];
Object.assign(process.env, {
  PGLITE_DIR: "memory://",
  MOBILE_CONFIG: JSON.stringify(local),
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
});

const FREE = "free-model";
const day = kstDay();
const pending: Promise<unknown>[] = [];
let token = "", userId = "", roomId = "";

function request(path: string, body?: unknown, method = body ? "POST" : "GET", headers: Record<string, string> = {}) {
  return new Request("http://" + local.host + "/api/mobile/v1" + path, {
    method,
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      host: local.host, "x-app-build": "1", "x-contract": "1", "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}), ...headers,
    },
  });
}
async function call(path: string, body?: unknown, method?: string) {
  const res = await mobileRequest(request(path, body, method), (p) => pending.push(p));
  const json = await res.json();
  assert.equal(res.status, 200, path + " " + json.error?.code);
  return json.data;
}
const board = async () => attendance.parse(await call("/attendance"));
/** 앱이 보내는 대화 한 번. 답변이 끝날 때까지 기다린다 */
async function send(patch: Record<string, unknown> = {}, key = randomUUID()) {
  const generationId = "g-" + randomUUID();
  const { seq } = await call("/rooms/" + roomId);
  const input = { generationId, kind: "submit", contextRev: seq, message: { id: randomUUID(), text: "오늘 어땠어?" }, ...patch };
  const res = await mobileRequest(request("/rooms/" + roomId + "/turns", input, "POST", { "idempotency-key": key }), (p) => pending.push(p));
  const { error, data } = await res.json();
  await Promise.all(pending.splice(0));
  const turn = res.status === 202 ? await call("/rooms/" + roomId + "/turns/" + input.generationId) : null;
  return { status: res.status, code: error?.code as string | undefined, duplicate: data?.duplicate, turn, input, key };
}
const attendances = () => db.select().from(checkIns).where(eq(checkIns.userId, userId));
const spent = () => db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, userId), eq(pointTransactions.type, "chat")));

before(async () => {
  await prepareLocal();
  ({ userId, roomId } = await webFixture());
  await db.insert(aiModels).values({ id: FREE, name: "무료 모델", cost: 10 });
  token = (await call("/bootstrap", { platform: "ios", build: 1, nonce: randomUUID(), bridgeVersions: [1] })).access;
  token = (await call("/auth/email", { mode: "login", ...reader })).access;
  await call("/me/age", { band: "19_plus", rev: 0 }, "PUT");
});
beforeEach(async () => {
  await db.delete(freeReplyUses);
  await db.delete(checkIns);
  await db.delete(pointTransactions);
  await db.delete(pointLots);
  await db.update(user).set({ points: 0 }).where(eq(user.id, userId));
  await db.update(aiModels).set({ enabled: true });
  await setSetting("checkinAttendanceEnabled", true);
  await setSetting("checkinAttendanceFrom", day);
  await setSetting("checkinAttendanceBonuses", "2:50");
  await setSetting("chatAttendanceEnabled", true);
  await setSetting("attendanceFreeModel", FREE);
  await setSetting("attendanceFreeReplies", 2);
});
after(closeDb);

async function allow() {
  const [consent] = await getConsents(db, userId, "ios");
  if (consent.action !== "allow")
    await setConsent(db, userId, "chat_memory", { action: "allow", manifestHash: consent.manifestHash, rev: consent.rev }, "web");
}

test("거절할 요청은 출석으로 세지 않고, 첫 대화는 차감 전에 보상을 받아 잔액이 없어도 답변을 받는다", async () => {
  assert.equal((await send()).code, "consent_required");
  await allow();
  assert.equal((await send({ contextRev: 99 })).code, "stale");
  assert.equal((await send({ message: { id: randomUUID(), text: "금지표식" } })).code, "unsafe_input");
  assert.equal((await send({ message: { id: randomUUID(), text: "/반복금지 /시간경과" } })).code, "invalid_input");
  assert.equal((await attendances()).length, 0);
  assert.deepEqual(await board(), {
    state: "ready", reward: 100, days: 7, stamps: { filled: 0, total: 28, bonuses: [{ day: 2, bonus: 50 }] },
    next: { inDays: 1, day: 2, bonus: 50 },
    free: { name: "무료 모델", limit: 2, left: 2, ready: true, own: false },
  });

  // 새 필드를 모르는 기존 화면의 요청: 앱의 기본 모델로 지금처럼 차감한다.
  const first = await send();
  assert.equal(first.status, 202);
  assert.deepEqual(first.turn.receipt, { base: 60, extra: 0, returned: 0, net: 60 });
  assert.equal(await getBalance(userId), 40);
  assert.equal((await board()).state, "done");
  // 같은 요청을 다시 보내도 출석·차감은 한 번이다.
  const again = await send(first.input, first.key);
  assert.equal(again.duplicate, true);
  assert.equal((await attendances()).length, 1);
  assert.equal(await getBalance(userId), 40);
  assert.equal((await db.select().from(freeReplyUses)).length, 0);
});

test("웹과 앱을 합쳐 하루 한 번만 출석하고, 무료 횟수도 나눠 쓴다", async () => {
  await allow();
  assert.ok(await recordAttendance(userId, "button"));
  assert.equal(await recordAttendance(userId, "button"), null);
  // 웹에서 한 번 썼다.
  const webUse = "web-" + randomUUID();
  await db.transaction((tx) => takeFreeReply(tx, userId, webUse, { day, limit: 2, modelId: FREE }));
  assert.equal((await board()).free?.left, 1);

  const free = await send({ freeReply: true });
  assert.deepEqual(free.turn.receipt, { base: 0, extra: 0, returned: 0, net: 0, free: "used" });
  assert.equal((await attendances()).length, 1);
  assert.equal(await getBalance(userId), 100);
  assert.equal(await freeRepliesUsed(userId, day), 2);
  const [reply] = await db.select().from(messages).where(eq(messages.id, free.turn.messageId));
  assert.deepEqual([reply.modelId, reply.cost, reply.readerSubmit], [FREE, 0, true]);

  // 횟수가 없는데 무료로 보낸 요청은 저장도 차감도 하지 않는다.
  const count = (await db.select().from(messages)).length;
  const gone = await send({ freeReply: true });
  assert.deepEqual([gone.status, gone.code], [409, "free_reply_gone"]);
  assert.equal(await getBalance(userId), 100);
  assert.equal((await db.select().from(messages)).length, count);
  assert.equal((await db.select().from(chatGenerations).where(eq(chatGenerations.id, gone.input.generationId))).length, 0);
  assert.equal((await call("/rooms/" + roomId)).activeGeneration, null);
  // 새 값을 보고 다시 보내면 그때 차감한다.
  assert.equal((await send({ message: gone.input.message })).turn.receipt.net, 60);
  assert.equal(await getBalance(userId), 40);
  assert.equal((await spent()).length, 1);
});

test("그날 첫 대화를 무료 답변으로 보내도 출석이 먼저 인정되고, 실패한 답변의 횟수는 돌아온다", async () => {
  await allow();
  const p = await mobilePrincipal(request("/me"), db, "dev");
  const [{ eventSeq }] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
  const provider: LocalProvider = { async *generate() { yield "금지표식"; }, async check() { return false; } };
  const { complete } = await startTurn(p!, roomId, randomUUID(), {
    kind: "submit", generationId: "g-" + randomUUID(), contextRev: eventSeq, withImage: false, freeReply: true,
    message: { id: randomUUID(), text: "들려 줄래?" },
  }, randomBytes(32), provider);
  assert.equal(await freeRepliesUsed(userId, day), 1);
  assert.equal((await complete)?.status, "failed");
  assert.equal(await freeRepliesUsed(userId, day), 0);
  assert.equal(await getBalance(userId), 100);
  assert.deepEqual([(await board()).state, (await board()).free?.left], ["done", 2]);
  // 이어 쓰기와 다시 생성도 같은 횟수를 쓴다.
  const done = await send({ freeReply: true });
  assert.equal(done.turn.receipt.free, "used");
  assert.equal((await send({ kind: "regenerate", target: done.turn.messageId, message: undefined, freeReply: true })).turn.receipt.free, "used");
  assert.equal((await send({ kind: "continue", message: undefined, freeReply: true })).code, "free_reply_gone");
  assert.equal(await getBalance(userId), 100);
});

test("앱의 기본 모델이 무료 답변 모델이면 기존 화면의 요청도 먼저 무료 횟수를 쓴다", async () => {
  await allow();
  await setSetting("attendanceFreeModel", chatModelId()!);
  await setSetting("attendanceFreeReplies", 1);
  assert.equal((await board()).free?.own, true);
  assert.equal((await send()).turn.receipt.free, "used");
  assert.equal(await getBalance(userId), 100);
  assert.equal((await send({ freeReply: true })).code, "free_reply_gone");
  assert.equal((await send()).turn.receipt.net, 60);
});

test("운영을 끄거나 모델을 쓸 수 없으면 무료 답변과 대화 출석이 없고, 지갑 응답은 그대로다", async () => {
  await allow();
  await db.update(aiModels).set({ enabled: false }).where(eq(aiModels.id, FREE));
  assert.equal((await board()).free, null);
  assert.equal((await send({ freeReply: true })).code, "free_reply_gone");
  await db.delete(checkIns);
  await db.delete(pointTransactions);
  await setSetting("chatAttendanceEnabled", false);
  await setSetting("checkinAttendanceEnabled", false);
  await setSetting("attendanceFreeModel", "");
  assert.deepEqual([(await board()).state, (await board()).stamps, (await board()).free], ["off", null, null]);
  await grantPoints(userId, 60, "charge");
  assert.equal((await send()).status, 202);
  assert.equal((await attendances()).length, 0);
  // 설치된 앱은 지갑의 추가 필드를 거부한다.
  assert.deepEqual(Object.keys(readerWallet.parse(await call("/wallet"))).sort(), [
    "bindings", "bonus", "canOrder", "dev", "history", "memoryUntil", "mock", "paid", "unfinished",
  ]);
});

test("운영에서는 이용자가 동의한 수신 목록에 있는 모델만 앱 대화에 쓴다", () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { ...env };
  const recipients = { chat_memory: { base: "기본", check: "검사" }, image: { scene: "장면", vision: "검사" }, voice: { speech: "음성" } };
  Object.assign(env, {
    NODE_ENV: "production", VENICE_API_KEY: "test",
    MOBILE_AI_POLICY: JSON.stringify({ version: "v1", chat: "base", check: "check", scene: "scene", vision: "vision", speech: "speech", voice: "v", krwPerUsd: 1500, recipients }),
  });
  try {
    assert.equal(chatModelId(), "base");
    assert.deepEqual(["base", FREE].map(chatModelAllowed), [true, false]);
    env.MOBILE_AI_POLICY = "{}";
    assert.deepEqual([chatModelId(), chatModelAllowed("base")], [null, false]);
  } finally {
    for (const key of ["NODE_ENV", "VENICE_API_KEY", "MOBILE_AI_POLICY"])
      if (saved[key] === undefined) delete env[key];
      else env[key] = saved[key];
  }
});
