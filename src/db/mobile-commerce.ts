import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { donations, orders, payoutRequests, pointLots, pointTransactions, starTransactions, user } from "./schema";

const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const id = () => uuid("id").primaryKey().defaultRandom();
const created = () => at("created_at").notNull().defaultNow();
const delta = (name: string) => integer(name).notNull().default(0);

// 기존 웹 주문에는 스토어 정보가 없다. 구매 당시 권리와 견적은 연결 행에 동결한다.
export const storeOrders = pgTable(
  "store_orders",
  {
    orderId: text("order_id")
      .primaryKey()
      .references(() => orders.id),
    commandId: uuid("command_id").notNull().unique(),
    store: text("store").notNull(),
    app: text("app").notNull(),
    realm: text("realm").notNull(),
    binding: text("binding").notNull(),
    sku: text("sku").notNull(),
    version: integer("version").notNull(),
    won: integer("won").notNull(),
    paid: integer("paid").notNull(),
    bonus: integer("bonus").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    // 구매자에게 제시한 충전 조건을 주문 생성 시 고정한다. 이전 주문과 이용권은 무기한 크라운에 영향을 주지 않는다.
    renewablePaid: boolean("renewable_paid").notNull().default(false),
    // 기존 열 이름을 유지한다. 주문 생성 시 서버가 확정한 팬 유입 보상 적용 여부다.
    legacyFanAward: boolean("legacy_fan_award").notNull().default(false),
    createdAt: created(),
  },
  (t) => [
    check(
      "store_order_fields",
      sql`${t.store} in ('apple','play') and ${t.won}>0 and ${t.version}>0 and ${t.bonus}>=0
    and ((${t.paid}>0 and ${t.durationSeconds}=0) or (${t.paid}=0 and ${t.bonus}=0 and ${t.durationSeconds}=2592000))`,
    ),
    check("store_order_renewable_paid", sql`not ${t.renewablePaid} or (${t.store}='play' and ${t.paid}>0 and ${t.durationSeconds}=0)`),
    uniqueIndex("store_apple_token")
      .on(t.binding)
      .where(sql`${t.store}='apple'`),
  ],
).enableRLS();

export const storeTransactions = pgTable(
  "store_transactions",
  {
    id: id(),
    orderId: text("order_id")
      .notNull()
      .unique()
      .references(() => storeOrders.orderId),
    // HMAC(store, realm, app, transactionId 또는 purchaseToken). 증명 원문은 저장하지 않는다.
    externalMac: text("external_mac").notNull().unique(),
    state: text("state").notNull(),
    finish: text("finish").notNull(),
    revision: integer("revision").notNull(),
    purchasedAt: at("purchased_at"),
    verifiedAt: at("verified_at").notNull(),
    createdAt: created(),
  },
  (t) => [
    check(
      "store_tx_state",
      sql`${t.state} in ('pending','granted','revoked','review') and ${t.finish} in ('none','apple_finish','play_consume','play_acknowledge','done') and ${t.revision}>0`,
    ),
    index("store_tx_pending").on(t.finish, t.verifiedAt),
  ],
).enableRLS();

export const storeEvents = pgTable(
  "store_events",
  {
    id: id(),
    eventMac: text("event_mac").notNull().unique(),
    txn: uuid("txn")
      .notNull()
      .references(() => storeTransactions.id),
    revision: integer("revision").notNull(),
    factsMac: text("facts_mac").notNull(),
    createdAt: created(),
  },
  (t) => [index("store_events_tx").on(t.txn, t.revision)],
).enableRLS();

export const storeAdjustments = pgTable(
  "store_adjustments",
  {
    id: id(),
    txn: uuid("txn")
      .notNull()
      .references(() => storeTransactions.id),
    event: uuid("event")
      .notNull()
      .unique()
      .references(() => storeEvents.id),
    revision: integer("revision").notNull(),
    beforeWon: integer("before_won").notNull(),
    afterWon: integer("after_won").notNull(),
    unitsDelta: integer("units_delta").notNull(),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("store_adjustments_seq").on(t.txn, t.revision),
    check("store_adjustment_fields", sql`${t.beforeWon}>=0 and ${t.afterWon}>=0 and ${t.beforeWon}<>${t.afterWon}`),
  ],
).enableRLS();

// lotRef는 개인정보 없는 UUID다. 탈퇴 cascade로 원본이 사라져도 거래 연결은 유지한다.
export const lotEntries = pgTable(
  "lot_entries",
  {
    id: id(),
    eventKey: text("event_key").notNull(),
    seq: integer("seq").notNull(),
    kind: text("kind").notNull(),
    tx: uuid("tx").references(() => pointTransactions.id, { onDelete: "set null" }),
    lot: uuid("lot").references(() => pointLots.id, { onDelete: "set null" }),
    lotRef: uuid("lot_ref").notNull(),
    orderId: text("order_id"),
    donation: uuid("donation"),
    charge: uuid("charge"),
    available: delta("available_delta"),
    expired: delta("expired_delta"),
    held: delta("held_delta"),
    usage: delta("usage_delta"),
    revoked: delta("revoked_delta"),
    gap: delta("gap_delta"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("lot_entries_event").on(t.eventKey, t.seq),
    index("lot_entries_ref").on(t.lotRef, t.createdAt),
    index("lot_entries_order").on(t.orderId),
    index("lot_entries_tx").on(t.tx),
    index("lot_entries_donation")
      .on(t.donation)
      .where(sql`${t.donation} is not null`),
    index("lot_entries_charge")
      .on(t.charge)
      .where(sql`${t.charge} is not null`),
    check("lot_entries_kind", sql`${t.kind} in ('grant','spend','hold','commit','refund','expire','restore','adjust')`),
    check(
      "lot_entries_conserved",
      sql`${t.kind}='grant' or ${t.available}+${t.expired}+${t.held}+${t.usage}+${t.revoked}=${t.gap}`,
    ),
  ],
).enableRLS();

export const financialEffects = pgTable(
  "financial_effects",
  {
    id: id(),
    effectKey: text("effect_key").notNull().unique(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    kind: text("kind").notNull(),
    amount: integer("amount").notNull(),
    orderId: text("order_id"),
    donationId: uuid("donation_id").references(() => donations.id, { onDelete: "set null" }),
    starTx: uuid("star_tx")
      .unique()
      .references(() => starTransactions.id, { onDelete: "set null" }),
    sourceRef: uuid("source_ref").notNull(),
    createdAt: created(),
  },
  (t) => [index("financial_effects_user").on(t.userId, t.createdAt), index("financial_effects_order").on(t.orderId, t.kind)],
).enableRLS();

export const payoutAllocations = pgTable(
  "payout_allocations",
  {
    id: id(),
    payout: uuid("payout")
      .notNull()
      .references(() => payoutRequests.id),
    effect: uuid("effect")
      .notNull()
      .references(() => financialEffects.id),
    stars: integer("stars").notNull(),
    releasedAt: at("released_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("payout_allocation_key").on(t.payout, t.effect),
    index("payout_allocation_effect").on(t.effect),
    check("payout_allocation_positive", sql`${t.stars}>0`),
  ],
).enableRLS();

// 스토어 통지와 기기 재전송을 함께 처리한다. 처리 전·보류 건의 재조회 참조만 암호화해 보관한다.
export const storeInbox = pgTable(
  "store_inbox",
  {
    id: id(),
    eventMac: text("event_mac").notNull().unique(),
    store: text("store").notNull(),
    realm: text("realm").notNull(),
    kind: text("kind").notNull(),
    sealed: text("sealed"),
    state: text("state").notNull().default("queued"),
    attempts: delta("attempts"),
    availableAt: at("available_at").notNull().defaultNow(),
    createdAt: created(),
    completedAt: at("completed_at"),
  },
  (t) => [
    check("store_inbox_fields", sql`${t.store} in ('apple','play') and ${t.attempts}>=0
      and ((${t.state}='done' and ${t.sealed} is null and ${t.completedAt} is not null)
        or (${t.state} in ('queued','review') and ${t.sealed} is not null and ${t.completedAt} is null))`),
    index("store_inbox_ready").on(t.realm, t.state, t.availableAt),
  ],
).enableRLS();
