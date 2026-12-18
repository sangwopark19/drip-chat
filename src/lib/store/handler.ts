import "server-only";
import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { z } from "zod";

import { inReview } from "@/db";
import { orders, storeOrders, storeTransactions, userPasses } from "@/db/schema";
import { response } from "@/lib/access/start";
import { getAge } from "@/lib/mobile/auth/consent";
import type { Principal } from "@/lib/mobile/auth/session";
import type { MobileConfig } from "@/lib/mobile/environment";
import { isReviewAccount } from "./review";
import { liveContext, reviewContext, processNativeReceipt } from "./inbox";
import { appleApi } from "./providers";
import { DonationError } from "./donations";
import { confirmIntent, commitDonation, commitPayout, earnings } from "./confirm";
import { getWallet } from "@/lib/points";
import {
  storeRealm,
  externalReference,
  playAccount,
  type StoreContext,
  createStoreOrder,
  finishStorePurchase,
  getStoreOrder,
  listStoreProducts,
  issueMockPurchase,
  mockStoreContext,
  reconcileStorePurchase,
} from "./orders";

const selection = z.strictObject({
  sku: z.string().min(1).max(80),
  version: z.int().positive(),
  quote: z.strictObject({ currency: z.literal("KRW"), won: z.int().positive() }),
});
const orderId = z.string().regex(/^ord_[0-9a-f-]{36}$/);
const verify = z.strictObject({ orderId, proof: z.string().min(1).max(65536) });
const appleFinish = z.strictObject({ orderId, transactionId: z.string().regex(/^\d{1,32}$/) });
const finish = z.strictObject({ orderId });
const routes = new Set([
  "/purchases/mock",
  "/purchases/cancel",
  "/earnings",
  "/confirmations",
  "/donations",
  "/payouts",
  "/wallet",
  "/products",
  "/orders",
  "/purchases/verify",
  "/purchases/finish",
  "/purchases/sync",
]);

async function summary(userId: string, store: "apple" | "play", context: StoreContext) {
  const { config, db } = context;
  const mock = context.mode === "mock";
  const [wallet, age, [memory], unfinished, history] = await Promise.all([
    getWallet(userId, db),
    getAge(db, userId, mock ? 15 : 19),
    db
      .select({ end: userPasses.expiresAt })
      .from(userPasses)
      .where(
        and(
          eq(userPasses.userId, userId),
          eq(userPasses.kind, "memory_plus"),
          isNull(userPasses.canceledAt),
          gt(userPasses.expiresAt, new Date()),
          eq(userPasses.refundHeld, false),
        ),
      )
      .orderBy(desc(userPasses.expiresAt))
      .limit(1),
    db
      .select({
        orderId: storeOrders.orderId,
        sku: storeOrders.sku,
        binding: storeOrders.binding,
        won: storeOrders.won,
        state: storeTransactions.state,
        finish: storeTransactions.finish,
      })
      .from(storeOrders)
      .innerJoin(orders, eq(orders.id, storeOrders.orderId))
      .leftJoin(storeTransactions, eq(storeTransactions.orderId, storeOrders.orderId))
      .where(
        and(
          eq(orders.userId, userId),
          eq(storeOrders.store, store),
          eq(storeOrders.app, config.appId),
          eq(storeOrders.realm, storeRealm(context)),
          or(
            eq(orders.status, "pending"),
            eq(storeTransactions.finish, "apple_finish"),
            eq(storeTransactions.finish, "play_acknowledge"),
            eq(storeTransactions.finish, "play_consume"),
          ),
        ),
      )
      .orderBy(desc(storeOrders.createdAt))
      .limit(20),
    db
      .select({
        orderId: orders.id,
        won: storeOrders.won,
        refunded: orders.refundedAmount,
        paid: storeOrders.paid,
        createdAt: orders.createdAt,
        status: orders.status,
        store: storeOrders.store,
      })
      .from(storeOrders)
      .innerJoin(orders, eq(orders.id, storeOrders.orderId))
      .where(
        and(eq(orders.userId, userId), eq(storeOrders.app, config.appId), eq(storeOrders.realm, storeRealm(context))),
      )
      .orderBy(desc(storeOrders.createdAt))
      .limit(12),
  ]);
  return {
    ...wallet,
    canOrder: age?.band === "19_plus" && age.canAct,
    memoryUntil: memory?.end ?? null,
    unfinished,
    history,
    mock,
    bindings: store === "play" ? [playAccount(context, userId)] : unfinished.map((x) => x.binding),
  };
}

// 호출자는 라우팅 전에 서버 환경·DB 표식·세션을 대조한다. 인증된 플랫폼에서만 해당 구매처 주문에 접근할 수 있다.
export async function handleStore(
  request: Request,
  path: string,
  config: MobileConfig,
  secret: string,
  p: Principal,
): Promise<Response | null> {
  if (!routes.has(path) && !path.startsWith("/orders/")) return null;
  if (
    !p.userId ||
    p.scope !== "member" ||
    p.realm !== config.realm ||
    p.channel !== "native" ||
    !(config.realm === "dev" || config.realm === "prod")
  ) {
    return response(403, "restricted");
  }
  const store = p.platform === "ios" ? "apple" : "play";
  const mock = config.realm === "dev";
  const userId = p.userId;
  try {
    // 심사 계정은 운영의 주문·후원·수익·지갑에 연결하지 않는다.
    const review = !mock && isReviewAccount(userId);
    if (review !== inReview()) return response(403, "restricted");
    const context = mock
      ? mockStoreContext(config, secret)
      : review
        ? await reviewContext(config)
        : liveContext(config);
    const { db } = context;
    if (
      !mock &&
      (path === "/orders" ||
        path === "/products" ||
        path === "/donations" ||
        path === "/payouts" ||
        path === "/confirmations")
    ) {
      if (!/^[a-f0-9]{64}$/.test(process.env.MOBILE_STORE_INBOX_KEY ?? "")) throw Error("store_disabled");
      if (store === "apple") appleApi(review);
      else if (
        !process.env.MOBILE_PLAY_PUBLISHER ||
        !process.env.MOBILE_PLAY_SUBSCRIPTION ||
        !process.env.MOBILE_PLAY_PUSH_EMAIL
      )
        throw Error("store_disabled");
      listStoreProducts(context, store);
    }
    if (request.method === "GET") {
      if (path === "/earnings") return response(200, { ...(await earnings(userId, context)), mock });
      if (path === "/wallet") return response(200, await summary(userId, store, context));
      if (path === "/products") return response(200, { items: listStoreProducts(context, store), mock });
      if (path.startsWith("/orders/")) {
        const result = await getStoreOrder(context, userId, orderId.parse(path.slice(8)));
        return result.store === store ? response(200, result) : response(404, "unavailable");
      }
    }
    if (request.method === "POST") {
      const body = await request.json();
      if (path === "/confirmations") return response(200, await confirmIntent(p, body, context));
      if (path === "/donations" || path === "/payouts") {
        const key = z.uuid().parse(request.headers.get("idempotency-key"));
        return response(
          200,
          path === "/donations"
            ? await commitDonation(p, key, body, context)
            : await commitPayout(p, key, body, context),
        );
      }
      if (path === "/orders") {
        const commandId = z.uuid().parse(request.headers.get("idempotency-key"));
        const { sku, version, quote } = selection.parse(body);
        return response(
          200,
          await createStoreOrder(context, { userId, commandId, store, sku, version, won: quote.won }),
        );
      }
      if (path === "/purchases/sync") {
        z.strictObject({}).parse(body);
        return response(200, await summary(userId, store, context));
      }
      if (!mock && path === "/purchases/mock") return response(404, "unavailable");
      const parsed =
        path === "/purchases/verify"
          ? verify.parse(body)
          : !mock && path === "/purchases/finish"
            ? appleFinish.parse(body)
            : finish.parse(body);
      if ((await getStoreOrder(context, userId, parsed.orderId)).store !== store) return response(404, "unavailable");
      if (!mock && path === "/purchases/cancel") {
        const [closed] = await db
          .update(orders)
          .set({ status: "failed", failReason: "스토어 구매창 취소" })
          .where(
            and(
              eq(orders.id, parsed.orderId),
              eq(orders.userId, userId),
              eq(orders.provider, review ? store + "_test" : store),
              eq(orders.status, "pending"),
            ),
          )
          .returning({ orderId: orders.id });
        return closed ? response(200, closed) : response(409, "store_conflict");
      }
      if (path === "/purchases/mock") return response(200, await issueMockPurchase(context, userId, parsed.orderId));
      if (path === "/purchases/verify") {
        if (!mock) {
          const { proof } = verify.parse(body);
          return response(200, await processNativeReceipt(context, store, userId, parsed.orderId, proof));
        }
        const result = await reconcileStorePurchase(context, { userId, ...verify.parse(body) });
        return response(result.state === "pending" ? 202 : 200, result);
      }
      if (path === "/purchases/finish") {
        if (!mock) {
          if (store !== "apple") return response(403, "restricted");
          const { transactionId } = appleFinish.parse(body);
          const [txn] = await db
            .select({ mac: storeTransactions.externalMac })
            .from(storeTransactions)
            .where(eq(storeTransactions.orderId, parsed.orderId));
          if (!txn || txn.mac !== externalReference(context, "apple", transactionId)) throw Error("store_mismatch");
        }
        return response(200, await finishStorePurchase(context, userId, parsed.orderId, async () => true));
      }
    }
    return response(404, "unavailable");
  } catch (error) {
    if (error instanceof DonationError) {
      const code = ["expired_ticket", "key_conflict", "insufficient_balance", "unavailable"].includes(error.message)
        ? error.message
        : "restricted";
      return response(
        code === "unavailable" ? 404 : code === "expired_ticket" ? 410 : code === "key_conflict" ? 409 : 403,
        code,
      );
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) return response(400, "invalid_input");
    const code = error instanceof Error ? error.message : "";
    if (code === "store_disabled") return response(403, "restricted");
    if (code === "store_unavailable") return response(404, "unavailable");
    if (code === "age_required") return response(403, code);
    if (
      ["requote", "store_pending", "memory_active", "store_conflict", "store_proof", "store_mismatch"].includes(code)
    ) {
      return response(409, code);
    }
    throw error;
  }
}
