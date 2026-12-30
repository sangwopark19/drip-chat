import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, afterEach, before, beforeEach, mock, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { companyRows } from "@/components/legal/company";
import { closeDb, db, getDb } from "@/db";
import { aiUsage, characters, chatRooms, messages, notifications, returnReminders, talkOpinions, user } from "@/db/schema";
import type { CurrentUser } from "@/lib/session";
import { setSetting } from "@/lib/settings";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.ANALYTICS_INTERNAL_USER_IDS = "staff";
process.env.MOBILE_REVIEW_USER_IDS = "[]";
process.env.BETTER_AUTH_URL = "https://areun.example";

let current: CurrentUser | null = null;
export async function getCurrentUser() { return current; }
let mailer: typeof import("./return-mail");
let actions: typeof import("./actions/return-visit");
type Sent = { to: string[]; subject: string; html: string; headers?: Record<string, string> };
let sent: Sent[] = [];
let broken = false;

const at = (time: string) => new Date(`2027-01-05T${time}:00+09:00`);
const evening = at("20:00");
const room = "00000000-0000-4000-8000-000000000001";
const chat = (userId: string, createdAt: Date) => db.insert(aiUsage).values({ userId, roomId: room, kind: "chat", modelId: "free", createdAt });
const reader = (id: string) => ({ id, emailVerified: true, suspendedUntil: null });
const kinds = async () => Object.fromEntries((await db.select().from(returnReminders)).map(r => [r.userId, r.kind]));

before(async () => {
  const hooks = registerHooks({
    resolve: (id, context, next) => id === "@/lib/session" && context.parentURL?.endsWith("return-visit.ts")
      ? { shortCircuit: true, url: pathToFileURL(__filename).href } : next(id, context),
  });
  try {
    mailer = await import("./return-mail");
    actions = await import("./actions/return-visit");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(closeDb);
beforeEach(async () => {
  process.env.RESEND_API_KEY = "fixture-mail";
  sent = [];
  broken = false;
  mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    if (broken) return new Response("{}", { status: 500 });
    sent.push(JSON.parse(String(init.body)));
    return Response.json({});
  });
  await db.delete(aiUsage);
  await db.delete(user);
  await setSetting("returnMailEnabled", true);
});
afterEach(() => mock.restoreAll());

/** 어제 가입해 어제 대화하고 광고성 정보 수신에 동의한 회원 */
async function join(ids: string[], extra: Partial<typeof user.$inferInsert> = {}) {
  await db.insert(user).values(ids.map(id => ({
    id, name: id, email: id + "@example.invalid", emailVerified: true, marketingConsent: true, createdAt: new Date("2027-01-04T18:00:00+09:00"), ...extra,
  })));
  for (const id of ids) await chat(id, new Date("2027-01-04T18:30:00+09:00"));
}

test("동의한 첫날 이용자를 절반으로 나눠 한쪽에만 보내고, 다시 실행해도 한 통이다", async () => {
  const ids = Array.from({ length: 24 }, (_, i) => "reader" + i);
  await join(ids);
  const result = await mailer.sendReturnMails(evening);
  const groups = Object.values(await kinds());
  const test = groups.filter(kind => kind === "test").length;
  assert.equal(groups.length, ids.length);
  assert.ok(test > 4 && test < 20, `보내는 쪽 ${test}명`);
  assert.deepEqual(result, { due: test, sent: test, failed: 0 });
  assert.equal(new Set(sent.map(mail => mail.to[0])).size, test);
  assert.equal((await mailer.sendReturnMails(at("20:05")))?.sent, 0);
  assert.equal(sent.length, test);
});

test("동의·인증하지 않았거나 이미 돌아왔거나 탈퇴·정지·내부 계정이면 보내지 않는다", async () => {
  await join(["refused"], { marketingConsent: false });
  await join(["unverified"], { emailVerified: false });
  await join(["leaving"], { deletionRequestedAt: at("10:00") });
  await join(["stopped"], { suspendedUntil: new Date("2027-02-01T00:00:00+09:00") });
  await join(["admin"], { role: "admin" });
  await join(["staff", "today", "maker"]);
  await join(["older"], { createdAt: new Date("2027-01-02T18:00:00+09:00") });
  await db.insert(characters).values({ creatorId: "maker", name: "작품" });
  await chat("today", at("12:00"));
  await db.insert(user).values({ id: "silent", name: "silent", email: "silent@example.invalid", emailVerified: true, marketingConsent: true, createdAt: new Date("2027-01-04T18:00:00+09:00") });
  assert.deepEqual(await mailer.sendReturnMails(evening), { due: 0, sent: 0, failed: 0 });
  assert.deepEqual(await kinds(), {});
});

test("새벽까지 이어진 첫날 대화는 돌아온 것으로 치지 않는다", async () => {
  await join(["night"]);
  await chat("night", at("01:30"));
  await mailer.sendReturnMails(evening);
  assert.equal(Object.keys(await kinds()).length, 1);
});

test("직접 신청한 회원에게는 광고 표시·수신 거부·돌아올 주소를 담아 보낸다", async () => {
  await join(["asker"], { createdAt: new Date("2026-12-01T00:00:00+09:00") });
  const yesterday = new Date("2027-01-04T19:00:00+09:00");
  assert.equal(await mailer.askReturnMail(reader("asker"), false, yesterday), "asked");
  assert.deepEqual((await mailer.sendReturnMails(evening))?.sent, 1);
  const [mail] = sent;
  const [row] = await db.select().from(returnReminders);
  assert.ok(mail.subject.startsWith("(광고) "));
  assert.match(mail.html, /https:\/\/areun\.example\/chats\/last/);
  assert.equal(mail.headers?.["List-Unsubscribe"], `<https://areun.example/unsubscribe/${row.id}>`);
  assert.equal(mail.headers?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.ok(mail.html.includes(`/unsubscribe/${row.id}`));
  // 광고성 메일에는 보낸 곳과 수신 거부가 있어야 하고, 본인 확인 메일의 안내는 나오지 않는다.
  assert.ok(mail.html.includes("수신 거부") && companyRows().every(row => row.field !== "address" || mail.html.includes(row.value)));
  assert.doesNotMatch(mail.html, /본인이 요청하지 않았다면|붙여 넣으세요/);

  assert.equal(await mailer.unsubscribeReturnMail("없는 주소"), false);
  assert.equal(await mailer.unsubscribeReturnMail("00000000-0000-4000-8000-00000000000f"), false);
  assert.equal(await mailer.unsubscribeReturnMail(row.id), true);
  const [member] = await db.select().from(user).where(eq(user.id, "asker"));
  assert.deepEqual([member.marketingConsent, member.nightConsent], [false, false]);
  assert.equal((await db.select().from(notifications).where(eq(notifications.userId, "asker"))).length, 1);
});

test("신청할 때 동의 문구를 보지 않았으면 동의를 저장하지 않고, 신청은 취소할 수 있다", async () => {
  await join(["new"], { marketingConsent: false, createdAt: at("10:00") });
  assert.equal(await mailer.returnMailState(reader("new"), evening), "consent");
  assert.equal(await mailer.askReturnMail(reader("new"), false, evening), "consent");
  assert.deepEqual(await kinds(), {});
  assert.equal(await mailer.askReturnMail(reader("new"), true, evening), "asked");
  const [member] = await db.select().from(user);
  assert.deepEqual([member.marketingConsent, member.nightConsent, !!member.marketingConsentAt], [true, false, true]);
  assert.equal(await mailer.cancelReturnMail(reader("new"), evening), "ready");
  assert.deepEqual(await kinds(), {});
  assert.equal(await mailer.returnMailState({ ...reader("new"), emailVerified: false }, evening), "off");
});

test("실험을 껐거나 광고 메일을 보낼 수 없는 시각이면 보내지 않고, 실패한 메일은 다시 보내지 않는다", async () => {
  await join(["one"], { createdAt: new Date("2026-12-01T00:00:00+09:00") });
  await db.insert(returnReminders).values({ userId: "one", day: "2027-01-05", kind: "asked" });
  assert.equal(await mailer.sendReturnMails(at("21:00")), null);
  assert.equal(await mailer.sendReturnMails(at("07:59")), null);
  await setSetting("returnMailEnabled", false);
  assert.equal(await mailer.sendReturnMails(evening), null);
  assert.equal(await mailer.returnMailState(reader("one"), evening), "off");
  await setSetting("returnMailEnabled", true);
  broken = true;
  mock.method(console, "error", () => {});
  assert.deepEqual(await mailer.sendReturnMails(evening), { due: 1, sent: 0, failed: 1 });
  broken = false;
  assert.deepEqual(await mailer.sendReturnMails(evening), { due: 0, sent: 0, failed: 0 });
  assert.deepEqual(await kinds(), { one: "failed" });
});

test("대화 의견은 자기 방의 마지막 모델에 하루 한 번만 더하고 회원을 남기지 않는다", async () => {
  await join(["rater", "other"]);
  const [work] = await db.insert(characters).values({ creatorId: "other", name: "작품" }).returning();
  const [mine, theirs] = await db.insert(chatRooms).values([
    { userId: "rater", characterId: work.id }, { userId: "other", characterId: work.id },
  ]).returning();
  await db.insert(messages).values([
    { id: "m1", roomId: mine.id, role: "assistant", content: "첫 답변", modelId: "old", createdAt: at("10:00") },
    { id: "m2", roomId: mine.id, role: "assistant", content: "마지막 답변", modelId: "free", createdAt: at("11:00") },
    { id: "m3", roomId: theirs.id, role: "assistant", content: "남의 답변", modelId: "free" },
  ]);
  assert.equal((await actions.saveTalkOpinion(mine.id, "good")).ok, false);
  current = { ...reader("rater") } as CurrentUser;
  assert.equal((await actions.saveTalkOpinion(theirs.id, "good")).ok, false);
  assert.equal((await actions.saveTalkOpinion(mine.id, "bad:지어낸 사유" as never)).ok, false);
  const state = async () => {
    const result = await actions.loadReturnVisit();
    return result.ok && result.data;
  };
  assert.deepEqual(await state(), { mail: "ready", rated: false });
  for (const answer of ["bad", "good", "bad:repetitive", "bad:repetitive"] as const) assert.equal((await actions.saveTalkOpinion(mine.id, answer)).ok, true);
  assert.deepEqual(await state(), { mail: "ready", rated: true });
  const rows = await db.select().from(talkOpinions);
  assert.deepEqual(rows.map(r => [r.modelId, r.answer, r.total]).sort(), [["free", "bad", 1], ["free", "bad:repetitive", 1]]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["answer", "day", "modelId", "total"]);
  current = null;
});
