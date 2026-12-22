import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Database } from "@/db";
import { mobileEnvironment } from "@/db/mobile";
import { getAge } from "@/lib/mobile/auth/consent";
import { storeAdjustments, storeEvents, storeOrders, storeTransactions } from "@/db/mobile-commerce";
import { orders, user } from "@/db/schema";
import { expireUserLots, type Executor } from "@/lib/points";
import { paidExpiresAt } from "@/lib/paid-expiry";
import { CHARGE_PRODUCTS } from "@/lib/config";
import { openMobile, validateMobile, type MobileConfig } from "@/lib/mobile/environment";
import { isSuspended } from "@/lib/moderation-options";
import { assertReviewMarker } from "./review";
import { app, storeCatalog } from "./providers";
import { settleStoreReferral } from "./awards";
import { fixtureFacts, signFixture, verifyFixture } from "./fixture";
import { adjustCrowns, cancelMemory, grantCrowns, grantMemory, remainingMemory } from "./rights";

const stores = z.enum(["apple", "play"]);
type Store = z.infer<typeof stores>;
type Snapshot = typeof storeOrders.$inferSelect;
const request = z.strictObject({
  userId: z.string().min(1),
  commandId: z.uuid(),
  store: stores,
  sku: z.string().max(100),
  version: z.int().positive(),
  won: z.int().positive(),
});

// 실제 스토어 알림 도착 순서와 구분한다. revision은 모의 공급자가 다시 읽은 원거래의 상태 순번이다.
const purchase = z.strictObject({
  store: stores,
  realm: z.enum(["dev", "prod", "review"]),
  app: z.string(),
  binding: z.string(),
  sku: z.string(),
  externalId: z.string().min(1),
  eventId: z.string().min(1),
  revision: z.int().positive(),
  quantity: z.literal(1),
  currency: z.literal("KRW"),
  country: z.literal("KR"),
  won: z.int().positive(),
  refunded: z.int().nonnegative(),
  purchasedAt: z.date(),
  status: z.enum(["pending", "purchased", "refunded", "reversed"]),
});
export type Purchase = z.infer<typeof purchase>;
export type StoreContext = {
  mode: "mock" | "live" | "review";
  config: MobileConfig;
  db: Database;
  secret: string;
  now: () => Date;
  verify: (snapshot: Snapshot, proof: string) => Promise<Purchase>;
};

function mac(context: StoreContext, ...parts: unknown[]) {
  return createHmac("sha256", context.secret).update(JSON.stringify(parts)).digest("hex");
}

export const storeRealm = (context: StoreContext) => (context.mode === "review" ? "review" : context.config.realm);
function validateContext(context: StoreContext) {
  const config = validateMobile(context.config);
  const dev =
    process.env.NODE_ENV !== "production" &&
    !process.env.VERCEL &&
    config.realm === "dev" &&
    config.paymentMode === "mock" &&
    context.mode === "mock";
  const live =
    config.realm === "prod" && config.paymentMode === "live" && config.appId === app && context.mode !== "mock";
  if ((!dev && !live) || context.secret.length < 32) throw Error("store_disabled");
  return config;
}

async function guard(context: StoreContext, tx: Executor) {
  const config = validateContext(context);
  if (context.mode === "review") {
    assertReviewMarker((await tx.select().from(mobileEnvironment).for("share"))[0]);
    return;
  }
  await openMobile(config, async () => (await tx.select().from(mobileEnvironment).for("share"))[0] ?? null);
}

/** 로컬에서만 사용하는 합성 공급자. 클라이언트가 가격·사용자·구매 상태를 결정할 수 없다. */
export function mockStoreContext(config: MobileConfig, secret: string, executor = db): StoreContext {
  const context: StoreContext = {
    config,
    mode: "mock",
    db: executor,
    secret,
    now: () => new Date(),
    async verify(order, proof) {
      const result = purchase.safeParse(await verifyFixture(order.orderId, proof));
      if (!result.success) throw Error("store_proof");
      return result.data;
    },
  };
  validateContext(context);
  return context;
}

export function listStoreProducts(context: StoreContext, store: Store) {
  validateContext(context);
  stores.parse(store);
  const live = context.mode !== "mock" ? storeCatalog(store) : null;
  // 승인된 판매가가 없을 때 실제 스토어에서 합성 견적을 대신 쓰지 않는다.
  return [
    ...CHARGE_PRODUCTS.map((p) => ({
      store,
      sku: `crown.${p.amount}.v1` as const,
      productId: p.id,
      version: live?.version ?? 1,
      currency: "KRW",
      won: live ? live.prices[`crown.${p.amount}.v1` as keyof typeof live.prices] : (p.price * 13) / 10,
      paid: p.amount,
      bonus: p.bonus,
      durationSeconds: 0,
      paidValidity: store === "play" ? "renewable-year" : "perpetual",
    })),
    {
      store,
      sku: "memory.30d.v1",
      productId: "memory-plus-30",
      version: live?.version ?? 1,
      currency: "KRW",
      won: live ? live.prices["memory.30d.v1"] : 6370,
      paid: 0,
      bonus: 0,
      durationSeconds: 2_592_000,
      paidValidity: null,
    },
  ];
}

const orderRef = (s: Snapshot) => ({
  orderId: s.orderId,
  binding: s.binding,
  paid: s.paid,
  bonus: s.bonus,
  durationSeconds: s.durationSeconds,
  expiresAt: null,
  paidValidity: !s.paid ? null : s.renewablePaid ? "renewable-year" : "perpetual",
  store: s.store,
  sku: s.sku,
  won: s.won,
});

async function lockBuyer(tx: Executor, id: string, now: Date) {
  const [buyer] = await tx
    .select({ suspendedUntil: user.suspendedUntil, deleted: user.deletionRequestedAt })
    .from(user)
    .where(eq(user.id, id))
    .for("update");
  if (!buyer || buyer.deleted || isSuspended(buyer, now)) throw Error("store_unavailable");
}

export const playAccount = (context: StoreContext, uid: string) =>
  mac(context, "play-account", storeRealm(context), uid);
export const externalReference = (context: StoreContext, store: Store, id: string) =>
  mac(context, "purchase", store, context.config.appId, storeRealm(context), id);

export async function createStoreOrder(context: StoreContext, input: z.infer<typeof request>) {
  const { userId, commandId, sku, store, version, won } = request.parse(input);
  validateContext(context);
  return context.db.transaction(async (tx) => {
    await guard(context, tx);
    const now = context.now();
    await lockBuyer(tx, userId, now);
    const age = await getAge(tx, userId, context.mode !== "mock" ? 19 : 15);
    // 법정대리인 확인이 구현되기 전에는 미성년자 주문을 받지 않는다.
    if (age?.band !== "19_plus" || !age.canAct) throw Error("age_required");
    const [existing] = await tx
      .select({ snapshot: storeOrders, owner: orders.userId })
      .from(storeOrders)
      .innerJoin(orders, eq(storeOrders.orderId, orders.id))
      .where(eq(storeOrders.commandId, commandId));
    if (existing) {
      const s = existing.snapshot;
      if (
        s.realm !== storeRealm(context) ||
        s.app !== context.config.appId ||
        existing.owner !== userId ||
        s.store !== store ||
        s.sku !== sku ||
        s.version !== version ||
        s.won !== won
      ) {
        throw Error("store_conflict");
      }
      return orderRef(s);
    }
    const product = listStoreProducts(context, store).find((p) => p.sku === sku && p.version === version);
    if (!product || product.won !== won) throw Error("requote");
    const [pending] = await tx
      .select({ id: orders.id })
      .from(orders)
      .innerJoin(storeOrders, eq(orders.id, storeOrders.orderId))
      .where(and(eq(orders.userId, userId), eq(orders.status, "pending"), eq(orders.productId, product.productId)))
      .limit(1);
    if (pending) throw Error("store_pending");
    if (product.durationSeconds && store === "play" && (await remainingMemory(tx, userId, now)).length) {
      throw Error("memory_active");
    }
    const orderId = "ord_" + randomUUID();
    const binding = store === "apple" ? randomUUID() : playAccount(context, userId);
    const live = context.mode === "live";
    await tx.insert(orders).values({
      id: orderId,
      userId,
      kind: product.paid ? "charge" : "pass",
      productId: product.productId,
      orderName:
        context.mode !== "mock"
          ? product.paid
            ? `크라운 ${product.paid}개`
            : "메모리+ 30일"
          : product.paid
            ? `스토어 시험 충전 ${product.paid}`
            : "메모리+ 시험 30일",
      amount: won,
      provider: live ? store : store + "_test",
      method:
        context.mode !== "mock"
          ? store === "play"
            ? "Google Play"
            : "App Store"
          : store === "play"
            ? "Play 모의 결제"
            : "Apple 모의 결제",
      createdAt: now,
    });
    const [snapshot] = await tx
      .insert(storeOrders)
      .values({
        orderId,
        commandId,
        binding,
        app: context.config.appId,
        realm: storeRealm(context),
        store,
        sku,
        version,
        won,
        paid: product.paid,
        bonus: product.bonus,
        durationSeconds: product.durationSeconds,
        renewablePaid: product.paidValidity === "renewable-year",
        // 이전 주문은 생성 당시의 값을 유지한다. 신규 실결제는 웹과 같은 팬 유입 보상을 적용한다.
        legacyFanAward: live,
        createdAt: now,
      })
      .returning();
    return orderRef(snapshot);
  });
}

async function readOrder(tx: Executor, context: StoreContext, userId: string, orderId: string, lock = false) {
  const query = tx
    .select({ snapshot: storeOrders, order: orders })
    .from(storeOrders)
    .innerJoin(orders, eq(storeOrders.orderId, orders.id))
    .where(
      and(
        eq(orders.userId, userId),
        eq(orders.id, orderId),
        eq(storeOrders.realm, storeRealm(context)),
        eq(storeOrders.app, context.config.appId),
      ),
    );
  const [row] = await (lock ? query.for("update") : query);
  if (
    !row ||
    row.order.provider !== row.snapshot.store + (context.mode === "live" ? "" : "_test") ||
    row.order.amount !== row.snapshot.won
  ) {
    throw Error("store_unavailable");
  }
  return row;
}

async function stateOf(tx: Executor, orderId: string) {
  const [record] = await tx
    .select({ state: storeTransactions.state, finish: storeTransactions.finish })
    .from(storeTransactions)
    .where(eq(storeTransactions.orderId, orderId));
  return { orderId, state: record?.state ?? "pending", finish: record?.finish ?? "none" };
}

export async function getStoreOrder(context: StoreContext, userId: string, orderId: string) {
  validateContext(context);
  await guard(context, context.db);
  const { order, snapshot } = await readOrder(context.db, context, userId, orderId);
  return { ...orderRef(snapshot), refunded: order.refundedAmount, ...(await stateOf(context.db, orderId)) };
}

/** 기기에서 구매를 확인한 직후 대기 상태를 먼저 기록한다. 앱이 종료돼도 같은 증명을 다시 받을 수 있다. */
export async function issueMockPurchase(context: StoreContext, userId: string, orderId: string) {
  validateContext(context);
  await guard(context, context.db);
  const { snapshot } = await readOrder(context.db, context, userId, orderId);
  if (context.mode !== "mock") throw Error("store_disabled");
  const waiting = await signFixture(orderId, fixtureFacts(snapshot, true));
  await reconcileStorePurchase(context, { userId, orderId, proof: waiting });
  return { orderId, proof: await signFixture(orderId, fixtureFacts(snapshot)) };
}

function match(snapshot: Snapshot, facts: Purchase, now: Date) {
  if (
    facts.store !== snapshot.store ||
    facts.app !== snapshot.app ||
    facts.realm !== snapshot.realm ||
    facts.sku !== snapshot.sku ||
    facts.binding !== snapshot.binding ||
    facts.won !== snapshot.won ||
    facts.refunded > facts.won ||
    facts.purchasedAt < snapshot.createdAt ||
    facts.purchasedAt > now ||
    (["pending", "purchased"].includes(facts.status) && facts.refunded !== 0) ||
    (facts.status === "refunded" && !facts.refunded)
  )
    throw Error("store_proof");
}

/** 클라이언트 재시도와 공급자 모의 통지를 한 경로에서 처리한다. 공급자 대기 중에 tx를 열지 않는다. */
export async function reconcileStorePurchase(
  context: StoreContext,
  input: { userId: string; orderId: string; proof: string },
) {
  const { userId, orderId, proof } = input;
  validateContext(context);
  await guard(context, context.db);
  const { snapshot } = await readOrder(context.db, context, userId, orderId);
  const checked = purchase.safeParse(await context.verify(snapshot, proof));
  if (!checked.success) throw Error("store_proof");
  const facts = checked.data;
  const now = context.now();
  match(snapshot, facts, now);
  const externalMac = externalReference(context, facts.store, facts.externalId);
  const eventMac = mac(context, "event", facts.store, facts.app, facts.realm, facts.eventId);
  const factsMac = mac(context, "facts", {
    ...facts,
    eventId: undefined,
    // 반전 커밋 응답이 유실되면 재조회에서는 이미 반전된 같은 현재 상태로 보인다.
    status:
      context.mode !== "mock" && facts.status === "reversed"
        ? facts.refunded ? "refunded" : "purchased"
        : facts.status,
    revision: context.mode !== "mock" ? undefined : facts.revision,
  });
  return context.db.transaction(async (tx) => {
    await guard(context, tx);
    await lockBuyer(tx, userId, now);
    const { snapshot: current, order } = await readOrder(tx, context, userId, orderId, true);
    match(current, facts, now);
    const [previous] = await tx
      .select()
      .from(storeTransactions)
      .where(eq(storeTransactions.orderId, orderId))
      .for("update");
    if (previous && previous.externalMac !== externalMac) throw Error("store_mismatch");
    const [event] = await tx.select().from(storeEvents).where(eq(storeEvents.eventMac, eventMac));
    if (event) {
      if (event.txn !== previous?.id || event.factsMac !== factsMac) throw Error("store_mismatch");
      return stateOf(tx, orderId);
    }
    // 실제 공급자의 통지 도착시각을 원거래 순서로 사용하지 않는다. 조회 도중 다른 처리기가
    // 먼저 커밋했다면 상태를 다시 조회한다. 과거 응답으로 환불이나 반전을 덮지 않는다.
    if (context.mode !== "mock" && facts.revision !== (previous?.revision ?? 0) + 1) throw Error("store_race");
    const txn =
      previous ??
      (
        await tx
          .insert(storeTransactions)
          .values({
            orderId,
            externalMac,
            state: "pending",
            finish: "none",
            revision: facts.revision,
            verifiedAt: now,
          })
          .onConflictDoNothing()
          .returning()
      )[0];
    if (!txn) throw Error("store_mismatch");
    const [notice] = await tx
      .insert(storeEvents)
      .values({
        txn: txn.id,
        revision: facts.revision,
        eventMac,
        factsMac,
      })
      .returning({ id: storeEvents.id });
    if (previous && facts.revision <= previous.revision) {
      if (facts.revision === previous.revision) {
        const [conflict] = await tx
          .select()
          .from(storeEvents)
          .where(
            and(
              eq(storeEvents.txn, previous.id),
              eq(storeEvents.revision, previous.revision),
              sql`${storeEvents.factsMac}<>${factsMac}`,
            ),
          );
        if (conflict) throw Error("store_mismatch");
      }
      return stateOf(tx, orderId);
    }
    if (order.status === "failed") throw Error("store_mismatch");
    const first = order.status === "pending";
    if (
      (!first && facts.status === "pending") ||
      (txn.purchasedAt && +txn.purchasedAt !== +facts.purchasedAt) ||
      (order.refundedAmount > facts.refunded && facts.status !== "reversed") ||
      (facts.status === "reversed" && facts.refunded >= order.refundedAmount)
    )
      throw Error("store_mismatch");
    const update = async (state: string, finish: string) => {
      await tx
        .update(storeTransactions)
        .set({
          state,
          finish,
          revision: facts.revision,
          verifiedAt: now,
          purchasedAt: facts.status === "pending" ? null : facts.purchasedAt,
        })
        .where(eq(storeTransactions.id, txn.id));
      return stateOf(tx, orderId);
    };
    if (facts.status === "pending") return update("pending", "none");
    const canceled = facts.refunded === facts.won;
    const memory = current.durationSeconds > 0;
    if (memory) {
      if (facts.status === "reversed" || (facts.refunded && !canceled)) return update("review", "none");
      if (first && !canceled && !(await grantMemory(tx, userId, current, facts.purchasedAt, now)))
        return update("review", "none");
      if (!first && canceled && order.status === "paid") await cancelMemory(tx, userId, current, now);
    } else if (first) {
      await grantCrowns(tx, userId, current, facts.purchasedAt);
      if (current.renewablePaid && paidExpiresAt(facts.purchasedAt) <= now)
        await expireUserLots(tx, userId, now);
    }
    if (facts.refunded !== order.refundedAmount) {
      const unitsDelta = memory ? 0 : await adjustCrowns(tx, userId, current, facts.refunded, now);
      await tx.insert(storeAdjustments).values({
        txn: txn.id,
        revision: facts.revision,
        event: notice.id,
        beforeWon: order.refundedAmount,
        afterWon: facts.refunded,
        unitsDelta,
      });
    }
    await tx
      .update(orders)
      .set({
        status: canceled ? "canceled" : "paid",
        paidAt: facts.purchasedAt,
        refundedAmount: facts.refunded,
        bonusAmount: current.bonus,
      })
      .where(eq(orders.id, orderId));
    if (context.mode === "live") {
      await settleStoreReferral(tx, order, notice.id, current.legacyFanAward, facts.purchasedAt, facts.refunded);
    }
    const finish = facts.store === "apple" ? "apple_finish" : memory ? "play_acknowledge" : "play_consume";
    return update(canceled ? "revoked" : "granted", canceled ? "none" : txn.finish === "done" ? "done" : finish);
  });
}

/** 완료 호출 응답이 사라지면 다시 조회해서 확인한 경우에만 완료로 바꾼다. 지급은 반복하지 않는다. */
export async function finishStorePurchase(
  context: StoreContext,
  userId: string,
  orderId: string,
  confirm: (action: string, snapshot: Snapshot) => Promise<boolean>,
) {
  validateContext(context);
  await guard(context, context.db);
  const { snapshot } = await readOrder(context.db, context, userId, orderId);
  const state = await stateOf(context.db, orderId);
  const actions = ["apple_finish", "play_consume", "play_acknowledge"];
  if (state.state === "granted" && actions.includes(state.finish) && (await confirm(state.finish, snapshot))) {
    await context.db
      .update(storeTransactions)
      .set({ finish: "done" })
      .where(
        and(
          eq(storeTransactions.orderId, orderId),
          eq(storeTransactions.state, "granted"),
          inArray(storeTransactions.finish, actions),
        ),
      );
  }
  return stateOf(context.db, orderId);
}
