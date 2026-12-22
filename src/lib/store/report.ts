import "server-only";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  financialEffects,
  lotEntries,
  mobileEnvironment,
  orders,
  pointLots,
  storeAdjustments,
  storeEvents,
  storeOrders,
  storeTransactions,
} from "@/db/schema";
import { openMobile, type MobileConfig } from "@/lib/mobile/environment";

const size = 30;
export type View = "open" | "review" | "all";

/** 관리자 인증은 웹 페이지에서 한다. 대조는 일관된 읽기 전용 스냅샷만 사용한다. */
export async function storeReport(config: MobileConfig, view: View, page: number, suffix: string) {
  return db.transaction(
    async (tx) => {
      const env = await openMobile(config, async () => (await tx.select().from(mobileEnvironment))[0]);
      if (env.realm !== "dev" && env.realm !== "prod") throw Error("store_disabled");
      const pending = or(
        eq(orders.status, "pending"),
        inArray(storeTransactions.finish, ["apple_finish", "play_acknowledge", "play_consume"]),
      );
      const review = or(
        eq(storeTransactions.state, "review"),
        and(pending, sql`${storeOrders.createdAt}<now() - interval '15 minutes'`),
      );
      const rows = await tx
        .select({
          orderId: storeOrders.orderId,
          store: storeOrders.store,
          created: storeOrders.createdAt,
          won: storeOrders.won,
          refunded: orders.refundedAmount,
          paid: storeOrders.paid,
          bonus: storeOrders.bonus,
          transaction: storeTransactions.id,
          verified: storeTransactions.verifiedAt,
          state: storeTransactions.state,
          finish: storeTransactions.finish,
          status: orders.status,
          detached: sql<boolean>`${orders.userId} is null`,
          overdue: sql<boolean>`coalesce(${review},false)`,
        })
        .from(storeOrders)
        .innerJoin(orders, eq(orders.id, storeOrders.orderId))
        .leftJoin(storeTransactions, eq(storeTransactions.orderId, storeOrders.orderId))
        .where(
          and(
            eq(storeOrders.realm, env.realm),
            eq(storeOrders.app, env.appId),
            suffix ? sql`right(${storeOrders.orderId},${suffix.length}::integer)=${suffix}` : undefined,
            view === "open" ? pending : view === "review" ? review : undefined,
          ),
        )
        .orderBy(desc(storeOrders.createdAt), desc(storeOrders.orderId))
        .limit(size + 1)
        .offset((page - 1) * size);
      const items = rows.slice(0, size);
      const ids = items.map((r) => r.orderId);
      const txns = items.flatMap((r) => (r.transaction ? [r.transaction] : []));
      const events = await tx
        .select({ txn: storeEvents.txn, n: sql<number>`count(*)::int` })
        .from(storeEvents)
        .where(inArray(storeEvents.txn, txns))
        .groupBy(storeEvents.txn);
      const adjustments = await tx
        .select({ txn: storeAdjustments.txn, n: sql<number>`count(*)::int` })
        .from(storeAdjustments)
        .where(inArray(storeAdjustments.txn, txns))
        .groupBy(storeAdjustments.txn);
      const amounts = await tx
        .select({
          order: lotEntries.orderId,
          granted: sql<number>`coalesce(sum(${lotEntries.available}) filter(where ${lotEntries.kind}='grant'),0)::int`,
          available: sql<number>`sum(${lotEntries.available})::int`,
          expired: sql<number>`sum(${lotEntries.expired})::int`,
          held: sql<number>`sum(${lotEntries.held})::int`,
          used: sql<number>`sum(${lotEntries.usage})::int`,
          revoked: sql<number>`sum(${lotEntries.revoked})::int`,
          gap: sql<number>`sum(${lotEntries.gap})::int`,
          donated: sql<number>`coalesce(sum(${lotEntries.usage}) filter(where ${lotEntries.donation} is not null),0)::int`,
        })
        .from(lotEntries)
        .where(inArray(lotEntries.orderId, ids))
        .groupBy(lotEntries.orderId);
      const balances = await tx
        .select({ order: pointLots.orderId, remaining: sql<number>`sum(${pointLots.remaining})::int`, expired: sql<number>`sum(${pointLots.expiredRemaining})::int` })
        .from(pointLots)
        .where(inArray(pointLots.orderId, ids))
        .groupBy(pointLots.orderId);
      const credits = await tx
        .select({ order: financialEffects.orderId, stars: sql<number>`sum(${financialEffects.amount})::int` })
        .from(financialEffects)
        .where(and(inArray(financialEffects.orderId, ids), eq(financialEffects.kind, "chat")))
        .groupBy(financialEffects.orderId);
      return {
        hasNext: rows.length > size,
        items: items.map(({ transaction, ...row }) => {
          const usage = amounts.find((m) => m.order === row.orderId);
          const wallet = balances.find((b) => b.order === row.orderId);
          const expected = row.status === "paid" || row.status === "canceled" ? row.paid + row.bonus : 0;
          const mismatch =
            (usage?.granted ?? 0) !== expected ||
            (!!usage &&
              ((!row.detached && (usage.available !== wallet?.remaining || usage.expired !== wallet?.expired)) ||
                usage.granted + usage.gap !== usage.available + usage.expired + usage.held + usage.used + usage.revoked ||
                Math.min(usage.expired, usage.held, usage.available, usage.used, usage.revoked, usage.gap) < 0));
          return {
            ...row,
            usage,
            mismatch,
            stars: credits.find((c) => c.order === row.orderId)?.stars ?? 0,
            events: events.find((e) => e.txn === transaction)?.n ?? 0,
            adjustments: adjustments.find((a) => a.txn === transaction)?.n ?? 0,
          };
        }),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
