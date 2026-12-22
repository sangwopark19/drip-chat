import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { closeDb, db, getDb } from "@/db";
import {
  characters,
  chatRooms,
  mobileAccounts,
  mobileEnvironment,
  orders,
  pointLots,
  pointTransactions,
  storeAdjustments,
  storeTransactions,
  storeOrders,
  storeEvents,
  user,
  userPasses,
  lotEntries,
} from "@/db/schema";
import {
  comments,
  donations,
  financialEffects,
  payoutAllocations,
  payoutRequests,
  starTransactions,
} from "@/db/schema";
import { submitWork, reviewWork } from "@/lib/access/works";
import { issueGuest, mobilePrincipal, upgradeGuest, type Principal } from "@/lib/mobile/auth/session";
import { trialPurchases } from "../../../apps/mobile/src/billing.development";
import { signFixture, fixtureFacts } from "./fixture";
import { storeReport } from "./report";
import { handleStore } from "./handler";
import { createPayoutRequest, recordPayoutDecision } from "@/lib/payout-requests";
import { splitStars } from "./earnings";
import { donateOnce } from "./donations";
import { claimGeneration } from "@/lib/chat/generation";
import { finishGeneration, reserveChatCharge } from "@/lib/chat/charge-recovery";
import { paidAmountSince } from "@/lib/club";
import { paidExpiresAt, paidClaimUntil, extendedExpiry } from "@/lib/paid-expiry";
import { backfillPaidExpiry, extendPaidLots, listPaidLots, paidBreakdown } from "@/lib/paid-crowns";
import { countsAsRealPayment, fulfillOrder } from "@/lib/payments";
import { donationBalance, getBalance, getWallet, grantPoints, InsufficientPointsError, refundPoints, spendPoints } from "@/lib/points";
import { perpetualAdjustment, refundTarget, revokedState } from "./ledger";
import {
  createStoreOrder,
  finishStorePurchase,
  getStoreOrder,
  listStoreProducts,
  mockStoreContext,
  reconcileStorePurchase,
} from "./orders";

const config = {
  realm: "dev",
  host: "127.0.0.1:3817",
  dbId: "99275a6b-399b-461b-832c-7d62db119161",
  bucket: "mobile-local",
  appId: "ai.areun.mobile.dev",
  authIssuer: "local-v1",
  paymentMode: "mock",
  pushProject: "mock",
  emailMode: "sink",
  aiPool: "mock",
} as const;

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
const signed = mockStoreContext(config, randomBytes(32).toString("hex"));
// 정산 시나리오는 상태 순번을 직접 제어한다. HTTP·서명 시험은 실제 개발 서버 검증기를 사용한다.
const context: typeof signed = { ...signed, verify: async (order) => ({ ...fixtureFacts(order), revision: 1 }) };
const port = process.env.STORE_TEST_LOCAL_PORT;
before(async () => {
  const folder = { migrationsFolder: "./drizzle" };
  // 선택 실행은 새 로컬 PG17 컨테이너에만 연결한다. 실제 앱 DB 주소는 읽지 않는다.
  if (port) {
    const password = process.env.STORE_TEST_LOCAL_SECRET;
    assert.match(port, /^\d{4,5}$/);
    assert.match(password ?? "", /^[0-9a-f]{48}$/);
    process.env.DATABASE_URL = `postgres://postgres:${password}@127.0.0.1:${port}/mobile_store_fixture`;
    const pg = getDb() as unknown as Parameters<typeof migratePg>[0];
    const result = await pg.execute(
      sql`select current_setting('server_version_num')::int as version, to_regclass('public.orders') as existing`,
    );
    assert.ok(Number(result.rows[0].version) >= 170000 && Number(result.rows[0].version) < 180000);
    assert.equal(result.rows[0].existing, null);
    await migratePg(pg, folder);
    await migratePg(pg, folder);
  } else {
    await migrateLite(getDb() as Parameters<typeof migrateLite>[0], folder);
  }
  await assert.rejects(getStoreOrder(context, "missing", "missing"), /dbId/);
  await db.insert(mobileEnvironment).values({ dbId: config.dbId, realm: config.realm });
});
after(() => closeDb());

async function account() {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "시험", email: id + "@example.invalid" });
  await db.insert(mobileAccounts).values({ userId: id, ageBand: "19_plus", ageSource: "verified", checkedAt: new Date() });
  return id;
}

const quote = (userId: string, store: "apple" | "play" = "apple", sku = "crown.1000.v1", won = 1300) => ({
  userId,
  store,
  sku,
  won,
  version: 1,
  commandId: randomUUID(),
});
type Purchase = Awaited<ReturnType<typeof context.verify>>;
const simulate = (input: Partial<Purchase>) => ({
  ...context,
  verify: async (...args: Parameters<typeof context.verify>) => ({ ...(await context.verify(...args)), ...input }),
});
const receipt = (userId: string, orderId: string) => ({ userId, orderId, proof: "mock-approve" });

test("V15 주문 견적·회원·연령·환경 일치, 웹 결제 경로와 시험 매출 분리", async () => {
  const uid = await account();
  for (const store of ["apple", "play"] as const) {
    const items = listStoreProducts(context, store);
    assert.deepEqual(
      items.map((p) => [p.paid, p.bonus, p.durationSeconds]),
      [
        [1000, 0, 0],
        [5000, 250, 0],
        [10000, 600, 0],
        [30000, 2400, 0],
        [50000, 5000, 0],
        [0, 0, 2592000],
      ],
    );
  }
  assert.equal(countsAsRealPayment("other"), false);
  const input = quote(uid);
  await assert.rejects(createStoreOrder(context, { ...input, won: 1 }), /requote/);
  const [one, two] = await Promise.all([createStoreOrder(context, input), createStoreOrder(context, input)]);
  assert.deepEqual(one, two);
  await assert.rejects(createStoreOrder(context, { ...input, store: "play" }), /store_conflict/);
  await assert.rejects(createStoreOrder(context, quote(uid)), /store_pending/);
  await assert.rejects(getStoreOrder(context, await account(), one.orderId), /store_unavailable/);
  await assert.rejects(reconcileStorePurchase(context, receipt(await account(), one.orderId)), /store_unavailable/);
  await fulfillOrder(one.orderId);
  assert.equal(await getBalance(uid), 0);
  const minor = await account();
  await db.update(mobileAccounts).set({ ageBand: "under15" }).where(eq(mobileAccounts.userId, minor));
  await assert.rejects(createStoreOrder(context, quote(minor)), /age_required/);
  assert.equal(await db.$count(orders, eq(orders.userId, minor)), 0);
  assert.throws(() =>
    listStoreProducts({ ...context, config: { ...config, appId: "wrong" } as unknown as typeof config }, "play"),
  );
  await reconcileStorePurchase(context, receipt(uid, one.orderId));
  await grantPoints(uid, 1000, "charge");
  await backfillPaidExpiry();
  await extendPaidLots(uid);
  assert.equal((await listPaidLots(uid)).length, 1);
  assert.equal((await getWallet(uid)).paid, 2000);
  const [app] = await db.select().from(pointLots).where(eq(pointLots.orderId, one.orderId));
  assert.equal(app.expiresAt, null);
  assert.equal(await paidAmountSince(uid, new Date(0)), 0);
});

test("V17 회원·번들·상품·수량 불일치 차단, 저장 후 finish 응답 유실과 중복", async () => {
  const uid = await account();
  const { orderId } = await createStoreOrder(context, quote(uid, "apple", "crown.5000.v1", 6500));
  const request = receipt(uid, orderId);
  for (const bad of [
    { app: "wrong" },
    { store: "play" as const },
    { binding: randomUUID() },
    { sku: "other" },
    { won: 5000 },
    { quantity: 2 as 1 },
  ]) {
    await assert.rejects(reconcileStorePurchase(simulate(bad), request), /store_proof/);
  }
  assert.equal(await getBalance(uid), 0);
  const [one, two] = await Promise.all([reconcileStorePurchase(context, request), reconcileStorePurchase(context, request)]);
  assert.deepEqual(one, { orderId, state: "granted", finish: "apple_finish" });
  assert.deepEqual(two, one);
  await assert.rejects(
    finishStorePurchase(context, uid, orderId, async () => {
      throw Error("lost");
    }),
    /lost/,
  );
  await reconcileStorePurchase(context, request);
  assert.equal(await getBalance(uid), 5250);
  let calls = 0;
  for (let i = 0; i < 2; i++) {
    assert.equal(
      (
        await finishStorePurchase(context, uid, orderId, async () => {
          calls++;
          return true;
        })
      ).finish,
      "done",
    );
  }
  assert.equal(calls, 1);
  const next = await createStoreOrder(context, quote(uid, "apple", "crown.5000.v1", 6500));
  await assert.rejects(
    reconcileStorePurchase(simulate({ externalId: orderId }), receipt(uid, next.orderId)),
    /store_mismatch/,
  );
  assert.equal(await getBalance(uid), 5250);
});

test("V18 Play 승인 대기 → 완료 → 소비 확인, 뒤늦은 대기 통지는 무시", async () => {
  const uid = await account();
  const { orderId } = await createStoreOrder(context, quote(uid, "play"));
  const request = receipt(uid, orderId);
  assert.equal((await reconcileStorePurchase(simulate({ status: "pending" }), request)).state, "pending");
  assert.equal(await getBalance(uid), 0);
  const purchased = simulate({ revision: 2, eventId: randomUUID() });
  assert.equal((await reconcileStorePurchase(purchased, request)).finish, "play_consume");
  assert.equal(
    (await reconcileStorePurchase(simulate({ status: "pending", eventId: randomUUID() }), request)).state,
    "granted",
  );
  assert.equal((await finishStorePurchase(context, uid, orderId, async () => false)).finish, "play_consume");
  assert.equal(
    (await finishStorePurchase(context, uid, orderId, async (action) => action === "play_consume")).finish,
    "done",
  );
  assert.equal(await getBalance(uid), 1000);
});

test("V17 환불 선착 후 승인 재수신으로 취소를 풀지 않는다", async () => {
  const uid = await account();
  const { orderId } = await createStoreOrder(context, quote(uid));
  const request = receipt(uid, orderId);
  const refund = simulate({ revision: 3, status: "refunded", refunded: 1300, eventId: randomUUID() });
  assert.equal((await reconcileStorePurchase(refund, request)).state, "revoked");
  await reconcileStorePurchase(context, request);
  assert.equal(await getBalance(uid), 0);
  await assert.rejects(reconcileStorePurchase(simulate({ revision: 4, eventId: randomUUID() }), request), /store_mismatch/);
  const reversed = simulate({ revision: 5, status: "reversed", eventId: randomUUID() });
  await Promise.all([reconcileStorePurchase(reversed, request), reconcileStorePurchase(reversed, request)]);
  assert.equal(await getBalance(uid), 1000);
});

test("V19 13,000원 부분 환불·전액·반전, 사용 몫과 기본 보너스 추적", async () => {
  const uid = await account();
  const { orderId } = await createStoreOrder(context, quote(uid, "apple", "crown.10000.v1", 13000));
  const request = receipt(uid, orderId);
  await reconcileStorePurchase(context, request);
  await assert.rejects(spendPoints(uid, 7000, "donation", "", { cashOnly: true }), InsufficientPointsError);
  await spendPoints(uid, 7000, "image", "", { paidOnly: true });
  const [paid] = await db
    .select()
    .from(pointLots)
    .where(and(eq(pointLots.orderId, orderId), eq(pointLots.kind, "paid")));
  for (const [revision, refunded, revoked, gap, balance] of [
    [2, 5200, 4000, 1000, 0],
    [3, 13000, 10000, 7000, 0],
    [4, 0, 0, 0, 3600],
  ]) {
    const change = simulate({ revision, refunded, eventId: randomUUID(), status: refunded ? "refunded" : "reversed" });
    await Promise.all([reconcileStorePurchase(change, request), reconcileStorePurchase(change, request)]);
    assert.deepEqual(await revokedState(db, paid.id), { revoked, gap });
    assert.equal(await getBalance(uid), balance);
    assert.equal(await donationBalance(uid), 0);
  }
  assert.equal(refundTarget(650, 5200, 13000), 260);
  assert.ok(await db.$count(storeEvents));
  assert.ok(await db.$count(storeAdjustments));
});

test("V09·V19 예약 중 부분 환불과 생성 실패·중복 복구가 겹쳐도 과다 복원 없음", async () => {
  const uid = await account();
  const { orderId } = await createStoreOrder(context, quote(uid));
  const request = receipt(uid, orderId);
  await reconcileStorePurchase(context, request);
  const [work] = await db
    .insert(characters)
    .values({ creatorId: await account(), name: "가상", status: "published" })
    .returning();
  const [room] = await db.insert(chatRooms).values({ userId: uid, characterId: work.id }).returning();
  const generationId = randomUUID();
  await claimGeneration({ id: generationId, roomId: room.id, messageId: randomUUID(), kind: "submit", withImage: false });
  const charge = await reserveChatCharge({
    generationId,
    userId: uid,
    roomId: room.id,
    characterId: work.id,
    label: "가상",
    bonusOnly: false,
    total: 200,
  });
  const change = simulate({ revision: 2, refunded: 1170, status: "refunded", eventId: randomUUID() });
  await reconcileStorePurchase(change, request);
  assert.equal(await getBalance(uid), 0);
  const failure = () => finishGeneration(charge, { status: "failed", text: "" });
  await Promise.all([failure(), failure(), reconcileStorePurchase(change, request)]);
  assert.equal(await getBalance(uid), 100);
  assert.equal(await donationBalance(uid), 0);
  const [paid] = await db.select().from(pointLots).where(eq(pointLots.orderId, orderId));
  assert.deepEqual(await revokedState(db, paid.id), { revoked: 900, gap: 0 });
  const rows = await db.select().from(lotEntries).where(eq(lotEntries.lotRef, paid.id));
  assert.equal(
    rows.reduce((s, r) => s + r.held, 0),
    0,
  );
  assert.equal(
    rows.reduce((s, r) => s + r.available, 0),
    100,
  );
  const entries = await db.select().from(pointTransactions).where(eq(pointTransactions.userId, uid));
  assert.equal(
    entries.reduce((s, r) => s + r.amount, 0),
    100,
  );
  assert.equal(
    entries.filter((r) => r.type === "chat" || r.type === "refund").reduce((s, r) => s + r.amount, 0),
    0,
  );
});

test("V16 2월·31일에도 30일 유지, Play 대기 중 생긴 5일 권리는 뒤로 보전한다", async () => {
  const day = 86_400_000;
  for (const when of ["2028-02-01", "2028-07-01"]) {
    const uid = await account();
    const now = new Date(when + "T00:00:00Z");
    const clock = { ...context, now: () => now };
    const { orderId } = await createStoreOrder(clock, quote(uid, "play", "memory.30d.v1", 6370));
    const [prior] = await db
      .insert(userPasses)
      .values({
        userId: uid,
        productId: "memory-plus-30",
        kind: "memory_plus",
        startsAt: new Date(+now - 25 * day),
        expiresAt: new Date(+now + 5 * day),
      })
      .returning();
    const request = receipt(uid, orderId);
    assert.equal((await reconcileStorePurchase(clock, request)).finish, "play_acknowledge");
    await assert.rejects(createStoreOrder(clock, quote(uid, "play", "memory.30d.v1", 6370)), /memory_active/);
    const passes = await db.select().from(userPasses).where(eq(userPasses.userId, uid)).orderBy(userPasses.startsAt);
    assert.deepEqual(
      passes.map((p) => [+p.startsAt - +now, +p.expiresAt - +now]),
      [
        [0, 30 * day],
        [30 * day, 35 * day],
      ],
    );
    const change = simulate({ revision: 2, refunded: 6370, status: "refunded", eventId: randomUUID() });
    await reconcileStorePurchase({ ...change, now: () => new Date(+now + 10 * day) }, request);
    const [kept] = await db.select().from(userPasses).where(eq(userPasses.id, prior.id));
    assert.deepEqual([+kept.startsAt - +now, +kept.expiresAt - +now], [10 * day, 15 * day]);
  }
});

test("V19 무기한 묶음의 정수 수량 보존, 중복·반전", () => {
  for (let q = 1; q <= 25; q++)
    for (let used = 0; used <= q; used++)
      for (let target = 0; target <= q; target++) {
        const a = q - used;
        const delta = perpetualAdjustment(a, 0, 0, target);
        const left = a + delta.available;
        assert.equal(q + delta.gap, left + used + target);
        assert.ok(left >= 0 && delta.gap >= 0 && delta.gap <= used);
        assert.equal(perpetualAdjustment(left, target, delta.gap, target).available, 0);
        assert.equal(left + perpetualAdjustment(left, target, delta.gap, 0).available, a);
      }
});

async function member(userId: string, platform: Principal["platform"] = "ios") {
  const guest = await issueGuest(db, "dev", { platform, build: 1, nonce: randomUUID(), bridgeVersions: [1] });
  const session = (access: string) =>
    mobilePrincipal(
      new Request("http://127.0.0.1:3817/", {
        headers: { authorization: "Bearer " + access },
      }),
      db,
      "dev",
    );
  assert.ok(guest);
  const p = await session(guest.access);
  assert.ok(p);
  const upgraded = await db.transaction((tx) => upgradeGuest(tx, p, userId));
  assert.ok(upgraded);
  const principal = await session(upgraded.access);
  assert.ok(principal);
  return principal;
}

async function call(p: Principal, path: string, body?: unknown, key: string = randomUUID(), status = 200) {
  const req = new Request("http://127.0.0.1:3817/api/mobile/v1" + path, {
    method: body ? "POST" : "GET",
    headers: { "x-app-build": "6", "idempotency-key": key, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const response = await handleStore(req, path, config, context.secret, p);
  assert.ok(response);
  const json = await response.json();
  assert.equal(response.status, status, path + " " + json.error?.code);
  return json.data;
}

test("V15·V17 모의 지갑에서 진행 중인 주문 재조회 → 검증·완료 후 미해결 목록 제거", async () => {
  const uid = await account();
  const p = await member(uid);
  const [product] = (await call(p, "/products")).items;
  const order = await call(p, "/orders", {
    sku: product.sku,
    version: product.version,
    quote: { currency: "KRW", won: product.won },
  });
  assert.equal((await call(p, "/wallet")).unfinished[0].orderId, order.orderId);
  const open = await storeReport(config, "open", 1, order.orderId.slice(-12));
  assert.equal(open.items.length, 1);
  assert.equal(open.items[0].mismatch, false);
  await call(
    { ...p, channel: "view" },
    "/purchases/verify",
    { orderId: order.orderId, proof: "mock-approve" },
    randomUUID(),
    403,
  );
  assert.equal(await getBalance(uid), 0);
  await call(p, "/purchases/verify", { orderId: order.orderId, proof: "mock-approve" }, randomUUID(), 409);
  const pending = await call(p, "/purchases/mock", { orderId: order.orderId });
  assert.equal((await call(p, "/purchases/sync", {})).unfinished[0].state, "pending");
  assert.equal(await getBalance(uid), 0);
  const retry = await call(p, "/purchases/mock", { orderId: order.orderId });
  await Promise.all([call(p, "/purchases/verify", pending), call(p, "/purchases/verify", retry)]);
  const done = await call(p, "/purchases/finish", { orderId: order.orderId });
  assert.equal(done.finish, "done");
  const summary = await call(p, "/purchases/sync", {});
  assert.deepEqual([summary.paid, summary.history.length, summary.unfinished.length], [1000, 1, 0]);
});

test("V19 양쪽 스토어 충전만으로 웹 후원 불가, 일반 소비는 허용", async () => {
  const to = await account();
  for (const store of ["apple", "play"] as const) {
    const from = await account();
    const { orderId } = await createStoreOrder(context, quote(from, store));
    await reconcileStorePurchase(context, receipt(from, orderId));
    assert.equal(await donationBalance(from), 0);
    await assert.rejects(
      donateOnce({ commandId: randomUUID(), from, to, amount: 1000, message: "" }),
      (e) => e instanceof InsufficientPointsError && e.balance === 0,
    );
    // 차감 옵션을 생략하거나 유료 묶음을 직접 지정해도 후원은 같은 조건이다.
    await assert.rejects(spendPoints(from, 1, "donation"), InsufficientPointsError);
    await assert.rejects(spendPoints(from, 1, "donation", "", { onlyKind: "paid" }), InsufficientPointsError);
    // 예전 묶음의 출처가 비어 있어도 원주문과의 연결이 남아 있으면 제외한다.
    await db.update(pointLots).set({ source: "" }).where(eq(pointLots.orderId, orderId));
    assert.equal(await donationBalance(from), 0);
    await assert.rejects(spendPoints(from, 1, "donation"), InsufficientPointsError);
    assert.equal((await spendPoints(from, 1000, "image", "", { paidOnly: true })).balance, 0);
    assert.equal(await db.$count(donations, eq(donations.fromUserId, from)), 0);
  }
});

test("V19 출처가 빈 과거 스토어 묶음의 무기한·사용 취소·환불과 반전을 원주문으로 보전한다", async () => {
  for (const store of ["apple", "play"] as const) {
    const uid = await account();
    const { orderId } = await createStoreOrder(context, quote(uid, store, "crown.5000.v1", 6500));
    // 0058 적용 전에 발급한 주문은 승인 콜백이 나중에 와도 원래의 무기한 약정을 유지한다.
    await db.update(storeOrders).set({ renewablePaid: false }).where(eq(storeOrders.orderId, orderId));
    const request = receipt(uid, orderId);
    await reconcileStorePurchase(context, request);
    await db.update(pointLots).set({ source: "" }).where(eq(pointLots.orderId, orderId));
    await backfillPaidExpiry();
    assert.deepEqual(await listPaidLots(uid), []);
    assert.deepEqual(await extendPaidLots(uid), []);
    assert.equal(await donationBalance(uid), 0);
    const spent = await spendPoints(uid, 1500, "image", "", { paidOnly: true });
    const partial = simulate({ revision: 2, eventId: randomUUID(), status: "refunded", refunded: 5200 });
    await reconcileStorePurchase(partial, request);
    assert.equal(await getBalance(uid), 0);
    // 4천 회수 시 사용한 1,500 중 미회수 500을 먼저 상계한다.
    assert.equal(await refundPoints(uid, spent, "합성 사용 취소"), 1000);
    const reversed = simulate({ revision: 3, eventId: randomUUID(), status: "reversed", refunded: 0 });
    await reconcileStorePurchase(reversed, request);
    await reconcileStorePurchase(reversed, request);
    assert.equal(await getBalance(uid), 5250);
    assert.equal(await donationBalance(uid), 0);
    const rows = await db.select().from(pointLots).where(eq(pointLots.orderId, orderId));
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.source === "" && r.expiresAt === null && r.remaining === r.amount));
    assert.equal((await storeReport(config, "all", 1, orderId)).items[0].mismatch, false);
  }
});

test("V19 출처가 빈 과거 웹 묶음은 웹 만료를 유지하고 스토어 원주문과 충돌하는 환불은 보류한다", async () => {
  const uid = await account();
  await grantPoints(uid, 1000, "charge");
  await db.update(pointLots).set({ source: "", expiresAt: null }).where(eq(pointLots.userId, uid));
  await backfillPaidExpiry();
  const [web] = await db.select().from(pointLots).where(eq(pointLots.userId, uid));
  assert.ok(web.expiresAt);
  assert.equal(await donationBalance(uid), 1000);
  const { orderId } = await createStoreOrder(context, quote(uid, "apple"));
  const request = receipt(uid, orderId);
  await reconcileStorePurchase(context, request);
  const refund = simulate({ revision: 2, eventId: randomUUID(), status: "refunded", refunded: 1300 });
  for (const patch of [{ source: "store:play" }, { source: "charge" }, { source: "", amount: 999 }]) {
    await db.update(pointLots).set(patch).where(eq(pointLots.orderId, orderId));
    await assert.rejects(reconcileStorePurchase(refund, request), /store_lots/);
    assert.equal(await donationBalance(uid), 1000);
    assert.equal(await getBalance(uid), 2000);
  }
  await db.update(pointLots).set({ amount: 1000 }).where(eq(pointLots.orderId, orderId));
  await db.insert(pointLots).values({ userId: uid, kind: "paid", amount: 1000, remaining: 0, orderId, source: "" });
  await assert.rejects(reconcileStorePurchase(refund, request), /store_lots/);
  assert.equal((await getStoreOrder(context, uid, orderId)).refunded, 0);
});

test("V19 웹 후원은 혼합 잔액의 웹 묶음만 분할 차감하고 실패 롤백·재시도·스토어 환불을 구분한다", async () => {
  const from = await account(),
    to = await account();
  await db.update(user).set({ creatorGrade: "star" }).where(eq(user.id, to));
  const [work] = await db
    .insert(characters)
    .values({
      name: "가상 작품",
      creatorId: to,
      status: "published",
      visibility: "public",
      reviewStatus: "approved",
    })
    .returning();
  const version = await submitWork(db, to, work.id);
  assert.equal(await reviewWork(db, version.id, "approved"), true);
  await grantPoints(from, 6000, "charge");
  const { orderId } = await createStoreOrder(context, quote(from, "apple", "crown.5000.v1", 6500));
  await reconcileStorePurchase(context, receipt(from, orderId));
  await spendPoints(from, 1000, "image", "", { paidOnly: true });
  await grantPoints(from, 1000, "charge");
  const gift = { commandId: randomUUID(), from, to, workId: work.id, amount: 6000, message: "응원해요" };
  assert.equal(await donationBalance(from), 6000);
  await assert.rejects(donateOnce({ ...gift, amount: 6001 }), (e) => e instanceof InsufficientPointsError && e.balance === 6000);
  await db.execute(sql`alter table comments add constraint fail_test_comment check (donation_amount <> 6000)`);
  try {
    await assert.rejects(donateOnce(gift), (e) => e instanceof Error && /fail_test_comment/.test(String(e.cause)));
  } finally {
    await db.execute(sql`alter table comments drop constraint fail_test_comment`);
  }
  assert.equal((await getWallet(from)).paid, 11000);
  assert.equal(await donationBalance(from), 6000);
  assert.equal(await db.$count(donations, eq(donations.fromUserId, from)), 0);
  const [a, b] = await Promise.all([donateOnce(gift), donateOnce(gift)]);
  assert.equal(a.donationId, b.donationId);
  assert.notEqual(a.duplicate, b.duplicate);
  assert.equal(await donationBalance(from), 0);
  assert.equal((await getWallet(from)).paid, 5000);
  assert.equal(await db.$count(comments, eq(comments.characterId, work.id)), 1);
  const movements = await db.select().from(lotEntries).where(eq(lotEntries.donation, a.donationId));
  assert.deepEqual(movements.map((m) => m.usage).sort((a, b) => a - b), [1000, 5000]);
  assert.ok(movements.every((m) => m.orderId !== orderId));
  const change = simulate({ revision: 2, status: "refunded", refunded: 6500, eventId: randomUUID() });
  await reconcileStorePurchase(change, receipt(from, orderId));
  assert.equal(await getBalance(from), 0);
  const [effect] = await db.select().from(financialEffects).where(eq(financialEffects.donationId, a.donationId));
  assert.equal(effect.amount, 5100);
  const [record] = (await storeReport(config, "all", 1, orderId)).items;
  assert.equal(record.mismatch, false);
  assert.deepEqual([record.events, record.adjustments, record.usage?.gap, record.usage?.donated], [2, 1, 0, 0]);
  assert.ok(!JSON.stringify(record).includes(from));
  assert.ok(!JSON.stringify(record).includes(to));
  const [maker] = await db.select().from(user).where(eq(user.id, to));
  assert.equal(maker.stars, 5100);
  assert.equal(await db.$count(starTransactions, eq(starTransactions.userId, to)), 1);
});

test("V20 웹 정산 신청 배정 합 일치·중복 반려 한 번, 원천별 나머지 배정", async () => {
  const uid = await account();
  await db.update(user).set({ creatorVerifiedAt: new Date(), creatorGrade: "star", stars: 50000 }).where(eq(user.id, uid));
  const submit = () => createPayoutRequest(uid, 50000, "합성");
  const attempts = await Promise.all([submit(), submit()]);
  assert.equal(attempts.filter((a) => a.ok).length, 1);
  const [first] = await db.select().from(payoutRequests).where(eq(payoutRequests.userId, uid));
  assert.equal(first.net, 48350);
  assert.equal(await db.$count(payoutRequests, eq(payoutRequests.userId, uid)), 1);
  const allocations = () => db.select().from(payoutAllocations).where(eq(payoutAllocations.payout, first.id));
  assert.equal((await allocations()).reduce((s, a) => s + a.stars, 0), 50000);
  const reject = () => recordPayoutDecision({ id: first.id, decision: "rejected", adminNote: "합성" });
  await Promise.all([reject(), reject()]);
  assert.ok((await allocations()).every((a) => a.releasedAt));
  assert.equal((await db.select().from(user).where(eq(user.id, uid)))[0].stars, 50000);
  const parts = splitStars(11, [
    { ref: "a", orderId: null, used: 80 },
    { ref: "b", orderId: null, used: 35 },
  ]);
  assert.equal(
    parts.reduce((s, r) => s + r.amount, 0),
    11,
  );
  assert.equal(parts.find((p) => p.ref === "a")?.amount, 8);
});

test("V17·V18 ES256 합성 영수증의 변조·만료·다른 주문 및 서명된 잘못된 결제 사실은 지급하지 않는다", async () => {
  for (const store of ["apple", "play"] as const) {
    const uid = await account();
    const { orderId } = await createStoreOrder(signed, quote(uid, store));
    const [snapshot] = await db.select().from(storeOrders).where(eq(storeOrders.orderId, orderId));
    const facts = fixtureFacts(snapshot);
    const token = await signFixture(orderId, facts);
    const [header, body, signature] = token.split(".");
    const forged = header + "." + body + "." + (signature[0] === "a" ? "b" : "a") + signature.slice(1);
    for (const proof of [
      forged,
      await signFixture("ord_" + randomUUID(), facts),
      await signFixture(orderId, facts, new Date(Date.now() - 121_000)),
      await signFixture(orderId, { ...facts, won: 1 }),
      await signFixture(orderId, { ...facts, binding: randomUUID() }),
      await signFixture(orderId, { ...facts, app: "wrong" }),
      await signFixture(orderId, { ...facts, store: store === "apple" ? "play" : "apple" }),
    ]) {
      await assert.rejects(reconcileStorePurchase(signed, { userId: uid, orderId, proof }), /store_proof/);
    }
    assert.equal(await getBalance(uid), 0);
    assert.equal((await getStoreOrder(signed, uid, orderId)).finish, "none");
    const notify = async (revision: number, status: Purchase["status"], refunded: number) => {
      const proof = await signFixture(orderId, { ...facts, status, refunded, revision, eventId: randomUUID() });
      return reconcileStorePurchase(signed, { userId: uid, orderId, proof });
    };
    await notify(4, "refunded", 1300);
    await notify(3, "refunded", 650);
    assert.equal((await reconcileStorePurchase(signed, { userId: uid, orderId, proof: token })).state, "revoked");
    assert.equal(await getBalance(uid), 0);
    await notify(5, "reversed", 325);
    await notify(3, "refunded", 650);
    await notify(4, "refunded", 1300);
    assert.equal(await getBalance(uid), 750);
    await assert.rejects(notify(5, "reversed", 0), /store_mismatch/);
    await notify(6, "refunded", 1300);
    await notify(5, "reversed", 325);
    assert.equal(await getBalance(uid), 0);
    assert.equal((await getStoreOrder(signed, uid, orderId)).refunded, 1300);
  }
});

for (const [platform, sku, action] of [
  ["ios", "crown.1000.v1", "apple_finish"],
  ["android", "crown.1000.v1", "play_consume"],
  ["android", "memory.30d.v1", "play_acknowledge"],
] as const) {
  test(`V17·18 응답 유실 후 복구 · ${action} · 타계정이 동시에 같은 증명을 보내도 권리는 원계정에 한 번`, async () => {
    const uid = await account();
    const second = await account();
    const a = await member(uid, platform);
    const b = await member(second, platform);
    const memory = sku === "memory.30d.v1";
    const { orderId } = await call(a, "/orders", {
      sku,
      version: 1,
      quote: { currency: "KRW", won: memory ? 6370 : 1300, ...(platform === "android" && !memory && { paidValidity: "renewable-year" }) },
    });

    // 서버 처리가 끝난 직후 앱에만 응답을 돌려주지 않는다. DB 연결 자체를 끊는 시험과 구분한다.
    const paths: string[] = [];
    let proof: unknown;
    const dropResponse = (path: string) => async (route: string, body?: unknown) => {
      paths.push(route);
      const result = await call(a, route, body);
      if (route === "/purchases/mock") proof = result;
      if (route === path) throw Error("response_lost");
      return result;
    };
    const first = trialPurchases(platform, dropResponse("/purchases/verify"));
    await assert.rejects(first.start(orderId), /response_lost/);
    first.close();
    assert.ok(proof);
    const [pending] = (await call(a, "/purchases/sync", {})).unfinished;
    assert.deepEqual([pending.orderId, pending.state, pending.finish], [orderId, "granted", action]);

    const restarted = trialPurchases(platform, dropResponse("/purchases/finish"));
    const [retried, result, stranger] = await Promise.all([
      call(a, "/purchases/verify", proof),
      restarted.sync(),
      call(b, "/purchases/sync", {}),
      call(b, "/purchases/mock", { orderId }, randomUUID(), 404),
      call(b, "/purchases/verify", proof, randomUUID(), 404),
      call(b, "/purchases/finish", { orderId }, randomUUID(), 404),
      call(b, "/orders/" + orderId, undefined, randomUUID(), 404),
    ]);
    assert.equal(retried.state, "granted");
    assert.deepEqual(result, ["pending"]);
    assert.deepEqual([stranger.paid, stranger.history, stranger.unfinished, stranger.memoryUntil], [0, [], [], null]);
    restarted.close();

    const restored = trialPurchases(platform, dropResponse("none"));
    assert.deepEqual(await restored.sync(), []);
    assert.equal(await restored.receive(proof), "done");
    restored.close();
    assert.equal(paths.filter((path) => path === "/purchases/finish").length, 1);
    const state = await call(a, "/orders/" + orderId);
    assert.deepEqual([state.state, state.finish], ["granted", "done"]);
    assert.equal(await db.$count(storeTransactions, eq(storeTransactions.orderId, orderId)), 1);
    assert.equal(await db.$count(pointLots, eq(pointLots.orderId, orderId)), memory ? 0 : 1);
    assert.equal(await db.$count(userPasses, eq(userPasses.orderId, orderId)), memory ? 1 : 0);
    assert.equal(await db.$count(userPasses, eq(userPasses.userId, second)), 0);
    assert.deepEqual([await getBalance(uid), await getBalance(second)], [memory ? 0 : 1000, 0]);
  });
}

test("웹과 Play 1년 충전은 연장하되 후원에는 웹만, Apple과 충전 보너스는 무기한", async () => {
  const uid = await account();
  await grantPoints(uid, 700, "charge");
  for (const store of ["play", "apple"] as const) {
    const { orderId } = await createStoreOrder(context, quote(uid, store, "crown.5000.v1", 6500));
    await reconcileStorePurchase(context, receipt(uid, orderId));
    const [snap] = await db.select().from(storeOrders).where(eq(storeOrders.orderId, orderId));
    assert.equal(snap.renewablePaid, store === "play");
    const rows = await db.select().from(pointLots).where(eq(pointLots.orderId, orderId));
    assert.equal(rows.length, 2);
    for (const lot of rows) assert.deepEqual(lot.expiresAt,
      lot.kind === "paid" && store === "play" ? paidExpiresAt(snap.createdAt) : null);
  }
  const { lots, sources } = await paidBreakdown(uid);
  assert.deepEqual(sources, { web: 700, play: 5000, playLegacy: 0, apple: 5000 });
  assert.equal(lots.length, 2);
  assert.equal(await donationBalance(uid), 700);
  assert.equal((await getWallet(uid)).paid, 10700);
  const ios = await member(uid);
  const android = await member(uid, "android");
  for (const p of [ios, android]) {
    assert.deepEqual((await call(p, "/wallet/validity")).sources, sources);
    assert.deepEqual(await call(p, "/wallet/extend", {}), { extended: 0 });
    await call({ ...p, channel: "view" }, "/wallet/extend", {}, randomUUID(), 403);
    await call(p, "/wallet/extend", { userId: uid }, randomUUID(), 400);
  }
  const lot = lots.find(l => l.origin === "play")!;
  const end = paidExpiresAt(lot.chargedAt);
  const before = new Date(+end - 30 * 86400000 - 1);
  assert.deepEqual(await extendPaidLots(uid, { noticeWindowOnly: true, now: before, lotId: lot.id }), []);
  let current = end;
  for (let i = 0; i < 4; i++) {
    const at = new Date(+current - 30 * 86400000);
    const opt = { noticeWindowOnly: true, now: at, lotId: lot.id };
    const results = (await Promise.all([extendPaidLots(uid, opt), extendPaidLots(uid, opt)])).flat();
    assert.equal(results.length, 1);
    assert.equal(results[0].amount, 5000);
    current = extendedExpiry(lot.chargedAt, current, at)!;
    assert.deepEqual(results[0].to, current);
  }
  assert.deepEqual(current, paidClaimUntil(lot.chargedAt));
  assert.deepEqual(await extendPaidLots(uid, {lotId:lot.id, now:new Date(+current-1000)}), []);
  // 5년을 모의하는 동안 별도로 연장하지 않은 웹 700개는 만료됐다.
  assert.equal(await donationBalance(uid), 0);
  assert.equal((await getWallet(uid)).paid, 10000);
});

test("Play 만료 후 취소·재전송·반전은 만료분을 처리하고 가용 잔액에 다시 넣지 않는다", async () => {
  const uid = await account();
  const { orderId } = await createStoreOrder(context, quote(uid, "play"));
  const request = receipt(uid, orderId);
  await reconcileStorePurchase(context, request);
  const [original] = await listPaidLots(uid);
  const now = new Date(+original.expiresAt + 500);
  const expired = () => db.select().from(pointLots).where(eq(pointLots.orderId, orderId));
  await db.update(pointLots).set({ source: "" }).where(eq(pointLots.orderId, orderId));
  await extendPaidLots(uid, { now, noticeWindowOnly:true });
  assert.equal((await expired())[0].expiredRemaining, 1000);
  assert.equal(await getBalance(uid), 0);
  const refund = { ...simulate({ revision: 2, eventId: randomUUID(), status: "refunded", refunded: 650 }), now: () => now };
  await reconcileStorePurchase(refund, request);
  await reconcileStorePurchase(refund, request);
  assert.equal((await expired())[0].expiredRemaining, 500);
  assert.equal((await storeReport(config, "all", 1, orderId)).items[0].mismatch, false);
  const undo = { ...simulate({ revision: 3, eventId: randomUUID(), status: "reversed", refunded: 0 }), now: () => now };
  await reconcileStorePurchase(undo, request);
  await reconcileStorePurchase(undo, request);
  const [lot] = await expired();
  assert.deepEqual([lot.remaining,lot.expiredRemaining], [0, 1000]);
  assert.equal(await getBalance(uid), 0);
  assert.equal((await storeReport(config, "all", 1, orderId)).items[0].mismatch, false);
});

test("기한을 표시하지 못하는 구버전 Android의 신규 충전은 차단하고 이용권과 복구는 유지", async () => {
  const uid = await account();
  const p = await member(uid, "android");
  const data = { sku:"crown.1000.v1", version:1, quote:{ currency:"KRW", won:1300 } };
  const legacy = async (path: string, body?: unknown) => {
    const res = await handleStore(new Request("http://127.0.0.1:3817/api/mobile/v1"+path, {
      method:body ? "POST":"GET", headers:{"x-app-build":"5","idempotency-key":randomUUID()},
      body:body ? JSON.stringify(body):undefined,
    }),path,config,context.secret,p);
    assert.ok(res);
    return res;
  };
  assert.deepEqual((await (await legacy("/products")).json()).data.items.map((i:{sku:string})=>i.sku), ["memory.30d.v1"]);
  assert.equal((await legacy("/orders",data)).status,426);
  assert.equal((await legacy("/purchases/sync",{})).status,200);
  await call(p,"/orders",data,randomUUID(),409);
  const quote = {...data.quote,paidValidity:"renewable-year"};
  const order = await call(p,"/orders",{...data,quote});
  assert.equal(order.paidValidity,"renewable-year");
  assert.equal((await call(p,"/products")).items.length,6);
  await call(await member(uid,"ios"),"/orders",{...data,quote},randomUUID(),409);
});
