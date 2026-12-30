import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { aiUsage, characters, freeReplyUses, orders, readerDaily, returnReminders, user } from "@/db/schema";
import { recordReaderDays, readerDays } from "@/lib/reader-daily";
import { setSetting } from "@/lib/settings";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.ANALYTICS_INTERNAL_USER_IDS = "staff";
process.env.MOBILE_REVIEW_USER_IDS = "[]";
before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

const start = +new Date("2027-01-04T00:00:00+09:00");
/** 1월 4일 0시(한국 시간)부터 며칠 몇 시 */
const at = (day: number, hour = 12) => new Date(start + (day * 24 + hour) * 3_600_000);
const dayOf = (day: number) => `2027-01-0${4 + day}`;
const room = "00000000-0000-4000-8000-000000000001";
const chat = (userId: string | null, createdAt: Date, extra: Partial<typeof aiUsage.$inferInsert> = {}) =>
  db.insert(aiUsage).values({ userId, roomId: room, kind: "chat", modelId: "free", createdAt, ...extra });
const now = at(5, 9);
const report = async () => new Map((await readerDays(28, now)).map(({ day, ...metrics }) => [day, metrics]));

test("끝난 날만 한 번 적고, 지운 방의 답변도 세고, 제작자와 내부 계정은 뺀다", async () => {
  await setSetting("attendanceFreeModel", "free");
  await setSetting("attendanceFreeReplies", 2);
  await db.insert(user).values(["back", "once", "quiet", "next", "late", "staff", "maker"].map(id => ({
    id, name: id, email: id + "@example.invalid", createdAt: id === "late" ? at(3, 20) : at(0, 20),
  })));
  await db.insert(characters).values({ creatorId: "maker", name: "작품" });
  // 방은 만들지 않았다. 호출 기록만 있으면 지운 방의 대화도 그대로 센다.
  await chat("back", at(0, 21));
  await chat("back", at(1, 21));
  await chat("once", at(0, 21));
  await chat("once", at(1, 19));
  // 첫날에는 대화하지 않고 가입 24시간 뒤에 처음 대화했다.
  await chat("next", at(1, 22));
  await chat("late", at(3, 21));
  for (const id of ["staff", "maker"]) for (const time of [at(0, 21), at(1, 21)]) await chat(id, time);
  // 실패한 답변, 다시 만들기, 방이 없는 호출은 대화로 세지 않는다.
  await chat("quiet", at(0, 21), { ok: false });
  await chat("quiet", at(1, 21), { kind: "regenerate" });
  await chat("quiet", at(1, 21), { roomId: null });
  await chat(null, at(0, 10), { note: "guest", roomId: null });

  const free = (userId: string, day: number, count: number) => db.insert(freeReplyUses).values(Array.from({ length: count }, (_, i) => ({
    userId, generationId: `${userId}-${day}-${i}`, day: dayOf(day), modelId: "free", createdAt: at(day, 21 + i / 10),
  })));
  await free("back", 0, 2);
  await free("once", 0, 1);
  await free("quiet", 0, 2);
  await free("once", 1, 2);
  await free("staff", 0, 2);
  const paid = { kind: "charge", productId: "p", orderName: "상품", amount: 1000, status: "paid", provider: "firstpay" } as const;
  await db.insert(orders).values([
    { ...paid, id: "real", userId: "quiet", paidAt: at(1, 10) },
    { ...paid, id: "test", userId: "once", paidAt: at(1, 23), provider: "mock" },
  ]);
  await db.insert(returnReminders).values([
    { userId: "back", day: dayOf(1), kind: "test", sentAt: at(1, 20) },
    { userId: "once", day: dayOf(1), kind: "control", createdAt: at(1, 20) },
    { userId: "quiet", day: dayOf(1), kind: "asked" },
    { userId: "maker", day: dayOf(1), kind: "asked", sentAt: at(1, 20) },
  ]);

  assert.ok(await recordReaderDays(now) > 0);
  const days = await report();
  assert.deepEqual(days.get(dayOf(0)), {
    signups: 4, chatted: 2, returned: 2, chatted_returned: 1, active: 2, replies: 2, guest_replies: 1,
    spent: 2, spent_back: 1, spent_paid: 1, spent_next: 2,
    mail_asked: 0, mail_asked_back: 0, mail_test: 0, mail_test_back: 0, mail_control: 0, mail_control_back: 0,
  });
  const second = days.get(dayOf(1))!;
  assert.deepEqual([second.active, second.replies, second.spent, second.spent_next], [3, 3, 1, 0]);
  // 보낸 회원은 보낸 뒤 대화했고, 비교군은 그 전에만 대화했다. 보내지 못한 신청과 제작자의 신청은 세지 않는다.
  assert.deepEqual([second.mail_test, second.mail_test_back, second.mail_control, second.mail_control_back, second.mail_asked], [1, 1, 1, 0, 0]);
  // 가입 48시간이 지나지 않은 날은 0이 아니라 비어 있다.
  assert.equal(days.get(dayOf(3))!.signups, undefined);
  assert.deepEqual([days.get(dayOf(3))!.active, days.get(dayOf(3))!.spent], [1, 0]);
  assert.equal(days.get(dayOf(4))!.spent, undefined);
});

test("다시 실행하거나 회원이 탈퇴해도 지난 숫자는 그대로다", async () => {
  const before = await db.select().from(readerDaily).orderBy(readerDaily.day, readerDaily.metric);
  assert.equal(await recordReaderDays(now), 0);
  await db.delete(user).where(eq(user.id, "back"));
  await db.delete(aiUsage).where(eq(aiUsage.userId, "back"));
  await recordReaderDays(now);
  assert.deepEqual(await db.select().from(readerDaily).orderBy(readerDaily.day, readerDaily.metric), before);

  // 하루 늦게 실행하면 새로 확정된 날만 더한다.
  await recordReaderDays(at(6, 9));
  const later = (await readerDays(28, at(6, 9))).find(d => d.day === dayOf(3))!;
  assert.deepEqual([later.signups, later.chatted, later.returned], [1, 1, 0]);
});
