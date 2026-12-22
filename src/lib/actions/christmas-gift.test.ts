import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { couponRedemptions, coupons, pointTransactions, rateLimits, user } from "@/db/schema";
import type { CurrentUser } from "@/lib/session";

/*
 * 크리스마스 쿠폰 자동 받기. 세션과 화면 갱신만 바꿔 끼우고 받기·수량·상태 조회는 실제 코드로 돌린다.
 */
let actingUser: CurrentUser | null = null;
let refreshed = 0;
export async function getCurrentUser() { return actingUser; }
export async function connection() {}
export async function cookies() { return { get: () => undefined }; }
export function refresh() { refreshed++; }
export function after_() {}
export { after_ as after };

let receive: (typeof import("./rewards"))["receiveChristmasGift"];
let gifts: typeof import("@/lib/coupon-gifts");
const realDate = Date;
const during = new Date("2026-12-26T12:00:00+09:00");

/** 행사 기간 안의 시각으로 고정한다. 인자를 준 Date는 그대로 둔다. */
function setNow(now: Date) {
  globalThis.Date = class extends realDate {
    constructor(...args: unknown[]) { super(...(args.length ? args : [now.getTime()]) as [number]); }
    static now() { return now.getTime(); }
  } as DateConstructor;
}

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  process.env.RESEND_API_KEY = "fake-key";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["next/server", "next/cache", "next/headers", "@/lib/session"].includes(id)) return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    receive = (await import("./rewards")).receiveChristmasGift;
    gifts = await import("@/lib/coupon-gifts");
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
beforeEach(async () => {
  setNow(during);
  refreshed = 0;
  await db.delete(couponRedemptions);
  await db.delete(coupons);
  await db.delete(rateLimits);
  await db.insert(coupons).values({
    code: gifts.GIFT_CODE, title: "크리스마스 선물", kind: "charge_double", reward: 0, maxBonus: 50_000, bonusExpiresDays: 30,
    endsAt: new Date("2027-01-04T00:00:00+09:00"),
  });
});
after(async () => { globalThis.Date = realDate; await closeDb(); });

let n = 0;
async function reader(patch: Partial<typeof user.$inferInsert> = {}) {
  const id = `reader-${++n}`;
  const [row] = await db.insert(user).values({ id, name: "독자", email: `${id}@example.invalid`, emailVerified: true, ...patch }).returning();
  actingUser = row as unknown as CurrentUser;
  return row;
}
const mine = (id: string) => db.select().from(couponRedemptions).where(eq(couponRedemptions.userId, id));
const taken = async () => (await db.select({ n: coupons.redeemedCount }).from(coupons))[0].n;

test("화면이 부르면 한 번만 받고, 다시 열거나 새로고침해도 받은 상태만 보여 준다", async () => {
  const me = await reader();
  assert.equal((await gifts.christmasGift(me.id, false))?.status, "ready");
  assert.equal((await mine(me.id)).length, 0, "상태를 읽는 것만으로는 받지 않는다");
  assert.deepEqual(await receive(), { status: "received" });
  assert.equal(refreshed, 1);
  for (let i = 0; i < 12; i++) assert.deepEqual(await receive(), { status: "held" }, "여러 번 불러도 횟수 제한에 걸리지 않는다");
  assert.equal((await gifts.christmasGift(me.id, false))?.status, "held");
  assert.deepEqual([(await mine(me.id)).length, await taken()], [1, 1]);
  assert.equal((await db.select().from(pointTransactions).where(eq(pointTransactions.userId, me.id))).length, 0, "받기만으로 크라운을 주지 않는다");
});

test("여러 탭이 동시에 받아도 기록과 수량은 하나이고 오류로 보이지 않는다", async () => {
  const me = await reader();
  const results = await Promise.all(Array.from({ length: 5 }, () => receive()));
  assert.equal(results.filter(r => r.status === "received").length, 1);
  assert.equal(results.filter(r => r.status === "held").length, 4);
  assert.deepEqual([(await mine(me.id)).length, await taken()], [1, 1]);
});

test("이메일 인증 전에는 받지 않고 할 일을 알려 준다. 인증하면 이어서 받는다", async () => {
  const me = await reader({ emailVerified: false });
  assert.deepEqual(await receive(), { status: "verify" });
  assert.equal((await gifts.christmasGift(me.id, true))?.status, "verify");
  assert.equal((await mine(me.id)).length, 0);
  actingUser = { ...actingUser!, emailVerified: true };
  assert.deepEqual(await receive(), { status: "received" });
});

test("비회원·정지 계정·기간 종료·수량 소진·이미 쓴 쿠폰을 구별한다", async () => {
  actingUser = null;
  assert.deepEqual(await receive(), { status: "login" });
  assert.equal((await gifts.christmasGift(null, true))?.status, "guest");

  await reader();
  actingUser = { ...actingUser!, suspendedUntil: new Date("2999-01-01T00:00:00Z") } as CurrentUser;
  assert.equal((await receive()).status, "error");

  const late = await reader();
  setNow(new Date("2027-01-04T00:00:00+09:00"));
  assert.deepEqual(await receive(), { status: "closed" });
  assert.equal(await gifts.christmasGift(late.id, false), null);

  setNow(during);
  await db.update(coupons).set({ maxRedemptions: 0 });
  assert.deepEqual(await receive(), { status: "closed" });

  await db.update(coupons).set({ maxRedemptions: null });
  assert.deepEqual(await receive(), { status: "received" });
  await db.update(couponRedemptions).set({ usedAt: during }).where(eq(couponRedemptions.userId, late.id));
  assert.deepEqual(await receive(), { status: "used" });
  assert.equal((await gifts.christmasGift(late.id, false))?.status, "used");
});
