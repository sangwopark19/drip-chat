import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { aiModels, appSettings, checkIns, pointLots, pointTransactions, user } from "@/db/schema";
import { CHECKIN_REWARD } from "@/lib/config";
import { getBalance, shiftDay } from "@/lib/points";
import { attendanceRules, setSetting } from "@/lib/settings";

/*
 * 버튼과 대화가 같은 하루 한 번의 출석을 기록하는지, 28칸 도장이 빠진 날을 건너 이어지는지 실제 DB로 확인한다.
 */
export async function connection() {}

let attendance: typeof import("./attendance");
let status: (typeof import("./queries/wallet"))["getCheckinStatus"];
const DAY = "2026-12-28";
const BONUSES = "3:50, 5:50, 7:100, 14:200, 28:300";

before(async () => {
  delete process.env.DATABASE_URL;
  delete process.env.RESEND_API_KEY;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/server") return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    attendance = await import("./attendance");
    status = (await import("./queries/wallet")).getCheckinStatus;
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(aiModels).values({ id: "light", name: "가벼운 모델", cost: 10 });
});
beforeEach(async () => {
  delete process.env.RESEND_API_KEY;
  await db.delete(appSettings);
});
after(closeDb);

async function reader(days: string[] = []) {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "독자", email: id + "@example.invalid", emailVerified: true });
  if (days.length) await db.insert(checkIns).values(days.map((day) => ({ userId: id, day, reward: CHECKIN_REWARD })));
  return { id, emailVerified: true };
}
async function stampsFrom(from: string) {
  await setSetting("checkinAttendanceEnabled", true);
  await setSetting("checkinAttendanceBonuses", BONUSES);
  await setSetting("checkinAttendanceFrom", from);
}
const back = (n: number) => shiftDay(DAY, -n);
const rewards = (id: string) => db.select().from(pointTransactions).where(and(eq(pointTransactions.userId, id), eq(pointTransactions.type, "checkin")));

test("버튼과 대화가 동시에 출석해도 하루 한 번만 기록하고 한 번만 지급한다", async () => {
  await setSetting("chatAttendanceEnabled", true);
  const me = await reader();
  const rules = await attendanceRules(DAY);
  const [button, chat, again] = await Promise.all([
    attendance.recordAttendance(me.id, "button", rules, DAY),
    attendance.attendByChat(me, rules, DAY),
    attendance.attendByChat(me, rules, DAY),
  ]);
  assert.equal([button, chat.record, again.record].filter(Boolean).length, 1);
  assert.ok(chat.attended && again.attended);
  assert.equal(await getBalance(me.id), CHECKIN_REWARD);
  assert.equal((await rewards(me.id)).length, 1);
  assert.equal(await attendance.recordAttendance(me.id, "button", rules, DAY), null);
  // 다음 날에는 다시 받는다.
  assert.ok((await attendance.attendByChat(me, rules, shiftDay(DAY, 1))).record);
  assert.equal(await getBalance(me.id), CHECKIN_REWARD * 2);
});

test("출석 보상은 제작자 정산에 들어가지 않는 보너스 묶음이고 7일 뒤 사라진다", async () => {
  await stampsFrom(back(2));
  const me = await reader([back(2), back(1)]);
  const record = await attendance.recordAttendance(me.id, "chat", undefined, DAY);
  assert.deepEqual([record?.stamp, record?.attendanceBonus, record?.reward], [3, 50, CHECKIN_REWARD + 50]);
  const [lot] = await db.select().from(pointLots).where(eq(pointLots.userId, me.id));
  assert.equal(lot.kind, "bonus");
  const days = (lot.expiresAt!.getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 6 && days <= 8, String(days));
  const [tx] = await rewards(me.id);
  assert.match(tx.description, /대화로 출석.*3번째 도장/);
  const [saved] = await db.select().from(checkIns).where(and(eq(checkIns.userId, me.id), eq(checkIns.day, DAY)));
  assert.equal(saved.reward, CHECKIN_REWARD + 50);
});

test("도장은 빠진 날을 건너 이어지고 시작일 전 출석은 세지 않으며 28칸 뒤 새 판을 시작한다", async () => {
  await stampsFrom(back(20));
  // 시작일 전 5일 + 시작일 뒤 띄엄띄엄 6일 → 오늘이 7번째 도장
  const skipped = await reader([...[25, 24, 23, 22, 21].map(back), ...[20, 17, 15, 9, 4, 2].map(back)]);
  const seventh = await attendance.recordAttendance(skipped.id, "button", undefined, DAY);
  assert.deepEqual([seventh?.stamp, seventh?.attendanceBonus, seventh?.streak], [7, 100, 1]);

  await stampsFrom(back(400));
  const full = await reader(Array.from({ length: 27 }, (_, i) => back(i + 1)));
  const last = await attendance.recordAttendance(full.id, "button", undefined, DAY);
  assert.deepEqual([last?.stamp, last?.attendanceBonus], [28, 300]);
  const renewed = await attendance.recordAttendance(full.id, "button", undefined, shiftDay(DAY, 1));
  assert.deepEqual([renewed?.stamp, renewed?.attendanceBonus], [1, 0]);
});

test("시작일이 없거나 오지 않았으면 켜 두어도 누적 보너스를 주지 않는다", async () => {
  await stampsFrom("");
  assert.equal((await attendanceRules(DAY)).stamps, null);
  await stampsFrom(shiftDay(DAY, 1));
  const me = await reader([back(2), back(1)]);
  const record = await attendance.recordAttendance(me.id, "button", undefined, DAY);
  assert.deepEqual([record?.stamp, record?.reward], [0, CHECKIN_REWARD]);
});

test("대화 출석을 끄면 대화로 출석하지 않지만, 버튼으로 출석한 날은 무료 답변 자격을 알려 준다", async () => {
  await setSetting("attendanceFreeModel", "light");
  await setSetting("attendanceFreeReplies", 6);
  const me = await reader();
  const rules = await attendanceRules(DAY);
  assert.deepEqual(await attendance.attendByChat(me, rules, DAY), { attended: false, record: null });
  assert.equal(await getBalance(me.id), 0);
  await attendance.recordAttendance(me.id, "button", rules, DAY);
  assert.deepEqual(await attendance.attendByChat(me, rules, DAY), { attended: true, record: null });
});

test("메일을 보내는 환경에서는 이메일을 인증하지 않은 계정이 대화해도 출석되지 않는다", async () => {
  process.env.RESEND_API_KEY = "fake-key";
  await setSetting("chatAttendanceEnabled", true);
  const me = await reader();
  const rules = await attendanceRules(DAY);
  assert.deepEqual(await attendance.attendByChat({ id: me.id, emailVerified: false }, rules, DAY), { attended: false, record: null });
  assert.equal((await rewards(me.id)).length, 0);
  assert.ok((await attendance.attendByChat(me, rules, DAY)).record);
});

test("리워드 화면은 오늘 찍을 칸·다음 보너스·무료 답변을 지급 규칙과 같게 보여 준다", async () => {
  const { kstDay } = await import("@/lib/points");
  const today = kstDay();
  await stampsFrom(shiftDay(today, -10));
  await setSetting("chatAttendanceEnabled", true);
  await setSetting("attendanceFreeModel", "light");
  await setSetting("attendanceFreeReplies", 6);
  const me = await reader([4, 3].map((n) => shiftDay(today, -n)));
  await db.delete(pointTransactions).where(eq(pointTransactions.userId, me.id));
  const before = await status(me.id);
  assert.deepEqual([before.stamps?.filled, before.preview.attendanceBonus, before.preview.total], [2, 50, CHECKIN_REWARD + 50]);
  assert.deepEqual(before.next, { inDays: 2, day: 5, bonus: 50 });
  assert.deepEqual(before.free, { modelId: "light", name: "가벼운 모델", limit: 6, left: 6, ready: true });
  assert.equal(before.byChat, true);
  const record = await attendance.recordAttendance(me.id, "button");
  assert.equal(record?.reward, before.preview.total);
  const later = await status(me.id);
  assert.deepEqual([later.stamps?.filled, later.receivedToday?.total, later.checkedToday], [3, CHECKIN_REWARD + 50, true]);
  assert.deepEqual(later.next, { inDays: 2, day: 5, bonus: 50 });
});
