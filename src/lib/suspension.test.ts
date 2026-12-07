import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adminActions, notifications, user } from "@/db/schema";
import { PERMANENT_SUSPEND_DAYS } from "@/lib/actions/admin-options";
import { sendSuspensionNotice } from "@/lib/suspension";

/*
 * 이용 정지 통지 발송: 가입 메일(Resend)과 알림으로 사유·기간·이의신청 방법을 보내고, 메일이 실패해도 예외 없이 결과만 돌려준다.
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
const admin = "suspension-admin";
const originalFetch = globalThis.fetch;
const until = new Date("2026-12-14T06:30:00.000Z");

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: admin, name: "관리자", email: "suspension-admin@test.local", role: "admin" });
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.RESEND_API_KEY;
});
after(() => closeDb());

async function member() {
  const id = randomUUID();
  const email = id + "@test.local";
  await db.insert(user).values({ id, name: "회원", email });
  return { id, email };
}

const noticeOf = (id: string) => db.select().from(notifications).where(and(eq(notifications.userId, id), eq(notifications.type, "system")));
const logOf = (id: string) => db.select().from(adminActions).where(and(eq(adminActions.targetId, id), eq(adminActions.action, "이용 정지")));

test("가입 메일로 사유·기간·이의신청 방법을 보내고 알림과 관리자 기록을 남긴다", async () => {
  const target = await member();
  process.env.RESEND_API_KEY = "test-key";
  const sent: { to: string[]; subject: string; html: string }[] = [];
  globalThis.fetch = async (input, options) => {
    assert.equal(String(input), "https://api.resend.com/emails");
    sent.push(JSON.parse(String(options?.body)));
    return Response.json({ id: "mail_1" });
  };

  const mailed = await sendSuspensionNotice(admin, { targetId: target.id, email: target.email, days: 7, reason: "괴롭힘·비방 - 반복 욕설", until });
  assert.equal(mailed, true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, [target.email]);
  assert.equal(sent[0].subject, "[아른] 계정 이용이 정지되었어요");
  // 본문 줄바꿈은 <br>로 나뉜다.
  assert.ok(sent[0].html.includes("사유: 괴롭힘·비방 - 반복 욕설<br>기간: 7일 (2026년 12월 14일 15:30까지, 한국 시간)<br>"));
  assert.ok(sent[0].html.includes("이의신청: 이 안내를 받은 날부터 30일 안에"));
  assert.ok(sent[0].html.includes("15일 안에 검토 결과"));
  assert.ok(sent[0].html.includes("/policy/terms"));
  assert.ok(!sent[0].html.includes("본인이 요청하지 않았다면"));

  const [notice] = await noticeOf(target.id);
  assert.equal(notice.title, "계정 이용이 정지되었어요");
  assert.ok(notice.body.includes("기간: 7일") && notice.body.includes("이의신청") && notice.body.includes("사유: 괴롭힘·비방 - 반복 욕설"));
  const [log] = await logOf(target.id);
  assert.equal(log.adminId, admin);
  assert.ok(log.note.includes("통지 메일 발송") && !log.note.includes("실패"));
});

test("메일 발송이 실패해도 예외를 던지지 않고, 알림은 남기며 실패를 돌려주고 기록한다", async () => {
  const target = await member();
  process.env.RESEND_API_KEY = "test-key";
  globalThis.fetch = async () => new Response("nope", { status: 500 });
  const errors: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    assert.equal(
      await sendSuspensionNotice(admin, { targetId: target.id, email: target.email, days: PERMANENT_SUSPEND_DAYS, reason: "결제·재화 악용", until }),
      false,
    );
  } finally {
    console.error = original;
  }
  assert.ok(errors.some((args) => args[0] === "[suspend:mail]"));
  const [notice] = await noticeOf(target.id);
  assert.ok(notice.body.startsWith("기간: 영구 정지"));
  const [log] = await logOf(target.id);
  assert.ok(log.note.startsWith("영구 정지 · 통지 메일 발송 실패(직접 보내야 함)"));
});

test("메일 설정이 없는 개발 환경에서는 발송 대신 기록만 하고 보낸 것으로 본다", async () => {
  const target = await member();
  const lines: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    assert.equal(await sendSuspensionNotice(admin, { targetId: target.id, email: target.email, days: 1, reason: "서비스 안정성·보안 위협", until }), true);
  } finally {
    console.info = original;
  }
  assert.ok(lines.some((line) => line.includes(`to=${target.email}`) && line.includes("계정 이용이 정지되었어요")));
  assert.equal((await noticeOf(target.id)).length, 1);
});
