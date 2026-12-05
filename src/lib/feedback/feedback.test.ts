import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { notifications, rateLimits, user } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { FEEDBACK_DAILY_KB, feedbackQuotaKey } from "@/lib/upload-limits";
import { getFeedbackFile, getFeedbackThread, listFeedback, saveFeedback } from "./data";
import { FeedbackError, parseFeedback, readFeedbackForm } from "./input";
import { MAX_FILE_BYTES, selectionError, type FeedbackMode } from "./options";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
const owner = { id: "creator", role: "user" };
const other = { id: "reader", role: "user" };
const admin = { id: "staff", role: "admin" };
before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values([owner, other, admin].map((me) => ({ ...me, name: me.id, email: `${me.id}@example.test` })));
});
after(() => closeDb());

function formFor(mode: FeedbackMode, body: string, threadId?: string) {
  const form = new FormData();
  form.set("mode", mode);
  form.set("body", body);
  form.set("requestId", crypto.randomUUID());
  if (threadId) form.set("threadId", threadId);
  return form;
}

test("파일만 올린 글도 비공개로 보관하고 글·첨부·추가 의견마다 권한을 확인한다", async () => {
  const form = formFor("new", "");
  form.append("files", new File(["캐릭터 편집 기록"], "편집.log"));
  const input = await parseFeedback(form);
  const id = await saveFeedback(owner, input);
  const thread = await getFeedbackThread(owner, "mine", id);
  assert.equal(thread?.title, "편집.log");
  const file = thread!.messages[0].attachments[0];
  assert.equal("bytes" in file, false);
  assert.equal(Buffer.from((await getFeedbackFile(owner, file.id))!.bytes).toString(), "캐릭터 편집 기록");
  assert.ok(await getFeedbackFile(admin, file.id));
  assert.equal(await getFeedbackFile(other, file.id), null);
  assert.equal(await getFeedbackThread(other, "mine", id), null);
  assert.equal(await getFeedbackThread(admin, "mine", id), null);
  assert.ok(await getFeedbackThread(admin, "inbox", id));
  assert.equal((await listFeedback(other, "mine", 1)).items.length, 0);
  await assert.rejects(listFeedback(other, "inbox", 1), { status: 403 });
  await assert.rejects(saveFeedback(other, await parseFeedback(formFor("followup", "추가", id))), { status: 404 });
  await assert.rejects(saveFeedback(owner, await parseFeedback(formFor("answer", "답변", id))), { status: 403 });
  await assert.rejects(saveFeedback(other, input), { status: 404 });
});

test("재전송해도 답변·알림을 한 번만 남기고 추가 의견을 보내면 다시 대기한다", async () => {
  const first = await parseFeedback(formFor("new", "새 제안"));
  const [id, sameId] = await Promise.all([saveFeedback(owner, first), saveFeedback(owner, first)]);
  assert.equal(id, sameId);
  const reply = await parseFeedback(formFor("answer", "확인했어요.", id));
  await Promise.all([saveFeedback(admin, reply), saveFeedback(admin, reply)]);
  const thread = await getFeedbackThread(owner, "mine", id);
  assert.equal(thread?.status, "answered");
  assert.equal(thread.messages.length, 2);
  assert.equal(thread.messages[1].staff, true);
  const alerts = await db.select().from(notifications).where(eq(notifications.href, `/feedback/${id}`));
  assert.deepEqual(alerts.map((row) => row.userId), [owner.id]);
  await saveFeedback(owner, await parseFeedback(formFor("followup", "추가 의견", id)));
  await saveFeedback(admin, reply);
  const waiting = await listFeedback(admin, "inbox", 1, "waiting", "새 제안");
  assert.deepEqual(waiting.items.map((item) => item.id), [id]);
});

test("첨부 용량 한도를 넘으면 글·메시지·파일과 차감량을 함께 되돌린다", async () => {
  const key = feedbackQuotaKey(other.id, kstDay());
  const max = FEEDBACK_DAILY_KB;
  await db.insert(rateLimits).values({ key, count: max, resetAt: new Date(Date.now() + 60_000) });
  const form = formFor("new", "파일");
  form.append("files", new File(["log"], "small.txt"));
  const data = await parseFeedback(form);
  await assert.rejects(saveFeedback(other, data), { status: 429 });
  assert.equal(await getFeedbackThread(other, "mine", data.threadId), null);
  const [quota] = await db.select().from(rateLimits).where(eq(rateLimits.key, key));
  assert.equal(quota.count, max);
});

test("파일 형식·개수·합계·본문과 길이 없는 multipart 요청도 서버에서 검사한다", async () => {
  assert.ok(selectionError([{ name: "large.pdf", size: MAX_FILE_BYTES + 1 }]));
  assert.ok(selectionError(Array(5).fill({ name: "file.txt", size: 1 })));
  assert.ok(selectionError([{ name: "empty.txt", size: 0 }]));
  for (const name of ["file.png", "file.pdf", "file.svg"]) {
    const form = formFor("new", "");
    form.append("files", new File(["다른 내용"], name));
    await assert.rejects(parseFeedback(form), FeedbackError);
  }
  await assert.rejects(parseFeedback(formFor("new", "  ")), FeedbackError);
  const form = formFor("new", "이미지");
  form.append("files", new File([new Uint8Array(MAX_FILE_BYTES + 65536)], "large.txt"));
  await assert.rejects(readFeedbackForm(new Request("http://localhost/api/feedback", { method: "POST", body: form })), { status: 413 });
});
