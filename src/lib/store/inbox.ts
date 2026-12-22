import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, getDb, inReview } from "@/db";
import { mobileEnvironment, orders, storeInbox as inbox, storeOrders, storeTransactions } from "@/db/schema";
import { refreshClubTier } from "@/lib/club";
import { openMobile, validateMobile, type MobileConfig } from "@/lib/mobile/environment";
import {
  storeRealm,
  externalReference,
  finishStorePurchase,
  reconcileStorePurchase,
  type StoreContext,
} from "./orders";
import { assertReviewMarker, reviewDb, reviewEnabled, isReviewAccount } from "./review";
import { app, appleApi, checkApple, playApi, type StoreCheck } from "./providers";

const storeName = z.enum(["apple", "play"]);
type Store = z.infer<typeof storeName>;
type Job = typeof inbox.$inferSelect;
const keyHex = z.string().regex(/^[a-f0-9]{64}$/);
export function liveContext(input: MobileConfig): StoreContext {
  const config = validateMobile(input);
  if (config.realm !== "prod" || config.appId !== app || config.paymentMode !== "live") throw Error("store_disabled");
  const secret = keyHex.parse(process.env.MOBILE_STORE_HMAC_KEY);
  return {
    config,
    db,
    secret,
    mode: "live",
    now: () => new Date(),
    verify: async () => {
      throw Error("store_disabled");
    },
  };
}

export async function reviewContext(config: MobileConfig): Promise<StoreContext> {
  const base = liveContext(config);
  const isolated = inReview() ? getDb() : await reviewDb();
  assertReviewMarker((await isolated.select().from(mobileEnvironment))[0]);
  return { ...base, mode: "review", db: isolated };
}

export function sealStoreJob(value: string, aad: string) {
  const key = Buffer.from(keyHex.parse(process.env.MOBILE_STORE_INBOX_KEY), "hex");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  return Buffer.concat([iv, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}
export function readStoreJob(payload: string, aad: string) {
  const key = Buffer.from(keyHex.parse(process.env.MOBILE_STORE_INBOX_KEY), "hex");
  const data = Buffer.from(payload, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  cipher.setAAD(Buffer.from(aad));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString("utf8");
}

const aad = (realm: string, store: string, eventMac: string, kind: string) =>
  JSON.stringify([realm, store, eventMac, kind]);
export async function enqueueStore(
  context: StoreContext,
  store: Store,
  kind: string,
  providerId: string,
  proof: string | null,
  completedAt = new Date(),
) {
  const { db } = context;
  const realm = storeRealm(context);
  const eventMac = createHmac("sha256", context.secret)
    .update(JSON.stringify([realm, store, providerId]))
    .digest("hex");
  const sealed = proof ? sealStoreJob(proof, aad(realm, store, eventMac, kind)) : null;
  const [job] = await db
    .insert(inbox)
    .values({ store, realm, kind, eventMac, sealed, ...(!proof ? { state: "done", completedAt } : {}) })
    .onConflictDoNothing()
    .returning();
  return job;
}

async function lookup(context: StoreContext, store: Store, facts: StoreCheck) {
  const { db } = context;
  const externalMac = externalReference(context, store, facts.externalId);
  const matches = await db
    .select({
      id: storeOrders.orderId,
      uid: orders.userId,
      won: storeOrders.won,
      createdAt: storeOrders.createdAt,
      revision: storeTransactions.revision,
      refunded: orders.refundedAmount,
      externalMac: storeTransactions.externalMac,
    })
    .from(storeOrders)
    .innerJoin(orders, eq(orders.id, storeOrders.orderId))
    .leftJoin(storeTransactions, eq(storeTransactions.orderId, storeOrders.orderId))
    .where(
      and(
        eq(storeOrders.store, store),
        eq(storeOrders.realm, storeRealm(context)),
        eq(storeOrders.app, context.config.appId),
        eq(storeOrders.binding, facts.binding),
        eq(storeOrders.sku, facts.sku),
        or(
          eq(storeTransactions.externalMac, externalMac),
          and(isNull(storeTransactions.id), eq(orders.status, "pending")),
        ),
      ),
    )
    .limit(3);
  const prior = matches.find((x) => x.externalMac === externalMac);
  const row = prior ?? (matches.length === 1 ? matches[0] : null);
  if (!row || !row.uid || facts.purchasedAt < row.createdAt || facts.won !== row.won) throw Error("store_mismatch");
  if (isReviewAccount(row.uid) !== (context.mode === "review")) throw Error("store_mismatch");
  return { ...row, uid: row.uid };
}

async function verify(context: StoreContext, store: Store, proof: string) {
  if (store === "apple") return checkApple(proof, context.mode === "review");
  return (await playApi()).check(proof, context.mode === "review");
}

async function settle(
  context: StoreContext,
  job: Job,
  proof: string,
  owner?: { uid: string; orderId: string; identity: StoreCheck },
) {
  const store = storeName.parse(job.store);
  const identity = owner?.identity ?? (await verify(context, store, proof));
  const row = await lookup(context, store, identity);
  if (owner && (row.uid !== owner.uid || row.id !== owner.orderId)) throw Error("store_mismatch");
  const api = store === "play" ? await playApi() : null;
  // UID·주문·직전 처리 순번을 읽은 뒤 저장할 사실을 새로 확인한다.
  const facts = api
    ? await api.check(proof, context.mode === "review")
    : await checkApple(proof, context.mode === "review");
  if (facts.externalId !== identity.externalId) throw Error("store_mismatch");
  if (job.kind === "REFUND" && !facts.refunded) throw Error("store_race");
  if (job.kind === "VOIDED" && !facts.refunded) throw Error("store_race");
  const reversing = facts.refunded < row.refunded;
  if (reversing && !(store === "apple" && job.kind === "REFUND_REVERSED")) throw Error("store_mismatch");
  if (job.kind === "PLAY_FINISH") {
    if (!api) throw Error("store_mismatch");
    const result = await finishStorePurchase(context, row.uid, row.id, async (action, snapshot) => {
      if (
        !["play_consume", "play_acknowledge"].includes(action) ||
        snapshot.store !== "play" ||
        facts.refunded === facts.won
      )
        throw Error("store_mismatch");
      if (!facts.complete) await api.complete(facts.sku, facts.externalId);
      return true;
    });
    return { ...result, sku: facts.sku, binding: facts.binding };
  }
  const result = await reconcileStorePurchase(
    {
      ...context,
      verify: async () => ({
        store,
        app,
        realm: context.mode === "review" ? "review" : "prod",
        country: "KR",
        currency: "KRW",
        quantity: 1,
        sku: facts.sku,
        binding: facts.binding,
        purchasedAt: facts.purchasedAt,
        won: facts.won,
        refunded: facts.refunded,
        eventId: job.eventMac,
        externalId: facts.externalId,
        revision: (row.revision ?? 0) + 1,
        status: reversing ? "reversed" : facts.refunded ? "refunded" : "purchased",
      }),
    },
    { userId: row.uid, orderId: row.id, proof },
  );
  if (result.state === "review") throw Error("store_mismatch");
  if (api && result.state === "granted" && result.finish !== "done") {
    // 기기·통지가 동시에 도착해도 구매 토큰별 한 실행만 소비/승인을 선점한다.
    const finish = await enqueueStore(context, store, "PLAY_FINISH", "finish:" + facts.externalId, proof);
    if (finish) await processJob(context, finish, { uid: row.uid, orderId: row.id, identity: facts });
  }
  if (context.mode === "live" && result.state === "granted" && !facts.refunded) await refreshClubTier(row.uid);
  return {
    ...result,
    sku: facts.sku,
    binding: facts.binding,
    ...(store === "apple" ? { transactionId: facts.externalId } : {}),
  };
}

async function processJob(
  context: StoreContext,
  job: Job,
  owner?: { uid: string; orderId: string; identity: StoreCheck },
): Promise<{
  orderId: string;
  state: string;
  finish: string;
  sku: string;
  binding: string;
  transactionId?: string;
}> {
  const { db } = context;
  const [claim] = await db
    .update(inbox)
    .set({ attempts: sql`${inbox.attempts}+1`, availableAt: new Date(Date.now() + 180_000) })
    .where(
      and(
        eq(inbox.id, job.id),
        eq(inbox.state, "queued"),
        eq(inbox.realm, storeRealm(context)),
        eq(inbox.attempts, job.attempts),
        lte(inbox.availableAt, sql`now()`),
      ),
    )
    .returning();
  if (!claim || !claim.sealed) throw Error("store_race");
  const active = and(eq(inbox.id, claim.id), eq(inbox.attempts, claim.attempts), eq(inbox.state, "queued"));
  try {
    const proof = readStoreJob(claim.sealed, aad(claim.realm, claim.store, claim.eventMac, claim.kind));
    const result = await settle(context, claim, proof, owner);
    await db.update(inbox).set({ state: "done", completedAt: new Date(), sealed: null }).where(active);
    return result;
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    const review = ["store_mismatch", "store_unavailable", "store_proof"].includes(code) || claim.attempts >= 48;
    const minutes = [1, 5, 30][claim.attempts - 1] ?? 60;
    await db
      .update(inbox)
      .set({ state: review ? "review" : "queued", availableAt: new Date(Date.now() + minutes * 60_000) })
      .where(active);
    throw error;
  }
}

export async function processNativeReceipt(
  context: StoreContext,
  store: Store,
  uid: string,
  orderId: string,
  proof: string,
) {
  // 인증된 사용자라도 타인의 거래나 임의 토큰을 복구 큐에 넣을 수 없다.
  const facts = await verify(context, store, proof);
  const row = await lookup(context, store, facts);
  if (row.uid !== uid || row.id !== orderId) throw Error("store_mismatch");
  const job = await enqueueStore(context, store, "NATIVE", "native:" + randomUUID(), proof);
  if (!job) throw Error("store_race");
  return processJob(context, job, { uid, orderId, identity: facts });
}

export async function drainReviewInbox(config: MobileConfig) {
  if (!inReview()) throw Error("review_scope");
  return drain(await reviewContext(config));
}

export async function drainStoreInbox(config: MobileConfig) {
  if (config.realm !== "prod") return { processed: 0, failed: 0, attention: 0 };
  await openMobile(config, async () => (await db.select().from(mobileEnvironment))[0]);
  if (!process.env.MOBILE_STORE_HMAC_KEY) {
    const queued = await db.$count(inbox, eq(inbox.state, "queued"));
    if (queued) throw Error("store_disabled");
    return { processed: 0, failed: 0, attention: 0 };
  }
  const context = liveContext(config);
  const total = await drain(context);
  if (reviewEnabled()) {
    const review = await drain(await reviewContext(config));
    total.processed += review.processed;
    total.failed += review.failed;
    total.attention += review.attention;
  }
  const checks = await Promise.allSettled([history(context, "apple"), history(context, "play")]);
  if (checks.some((x) => x.status === "rejected")) throw Error("store_history");
  return total;
}

async function history(context: StoreContext, store: Store) {
  const realm = storeRealm(context);
  const [last] = await context.db
    .select({ at: inbox.completedAt })
    .from(inbox)
    .where(and(eq(inbox.realm, realm), eq(inbox.store, store), eq(inbox.kind, "HISTORY")))
    .orderBy(sql`${inbox.completedAt} desc`)
    .limit(1);
  const end = Date.now() - 60_000;
  if (last?.at && end - +last.at < 12 * 3_600_000) return;
  const [first] = await context.db
    .select({ at: storeOrders.createdAt })
    .from(storeOrders)
    .where(and(eq(storeOrders.store, store), eq(storeOrders.realm, realm), eq(storeOrders.app, app)))
    .orderBy(storeOrders.createdAt)
    .limit(1);
  if (!first || +first.at >= end) return;
  // 이전 성공 구간부터 48시간을 겹쳐 조회한다. 제공자 보존기간을 넘긴 공백은 성공으로 기록하지 않는다.
  const start = last?.at ? Math.max(+first.at, +last.at - 48 * 3_600_000) : +first.at;
  if (Date.now() - start >= (store === "apple" ? 180 : 30) * 86_400_000) throw Error("store_history_gap");
  const seen = new Set<string>();
  let token: string | undefined;
  if (store === "apple") {
    const { appleNotice } = await import("./notices");
    const { api } = appleApi(false);
    do {
      const page = await api.getNotificationHistory(token ?? null, { startDate: start, endDate: end });
      for (const item of page.notificationHistory ?? []) {
        const notice = await appleNotice({ signedPayload: item.signedPayload });
        if (notice.sandbox) throw Error("store_history");
        await enqueueStore(context, store, notice.kind, notice.id, notice.proof);
      }
      token = page.hasMore ? z.string().min(1).parse(page.paginationToken) : undefined;
      if (token && seen.has(token)) throw Error("store_history");
      if (token) seen.add(token);
    } while (token);
  } else {
    const api = await playApi();
    do {
      const page = await api.voided(start, end, token);
      for (const item of page.voidedPurchases ?? []) {
        if (await api.sandbox(item.purchaseToken)) continue;
        const key = "void:" + item.purchaseToken + ":" + item.voidedTimeMillis;
        await enqueueStore(context, store, "VOIDED", key, item.purchaseToken);
      }
      token = page.tokenPagination?.nextPageToken;
      if (token && seen.has(token)) throw Error("store_history");
      if (token) seen.add(token);
    } while (token);
  }
  await enqueueStore(context, store, "HISTORY", "history:" + end, null, new Date(end));
}

async function drain(context: StoreContext) {
  const { db } = context;
  const ready = await db
    .select()
    .from(inbox)
    .where(and(eq(inbox.state, "queued"), eq(inbox.realm, storeRealm(context)), lte(inbox.availableAt, sql`now()`)))
    .orderBy(inbox.availableAt)
    .limit(10);
  const counts = { processed: 0, failed: 0, attention: 0 };
  if (ready.length) {
    for (const job of ready) {
      try {
        await processJob(context, job);
        counts.processed++;
      } catch {
        counts.failed++;
      }
    }
  }
  counts.attention = await db.$count(
    inbox,
    and(
      eq(inbox.realm, storeRealm(context)),
      or(
        eq(inbox.state, "review"),
        and(eq(inbox.state, "queued"), lte(inbox.createdAt, new Date(Date.now() - 15 * 60_000))),
      ),
    ),
  );
  if (counts.attention > 0) console.error("모바일 스토어 대조 필요", counts);
  return counts;
}
