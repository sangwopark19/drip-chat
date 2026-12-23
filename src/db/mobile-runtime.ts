import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { chatRooms, user } from "./schema";
import { mobileSessions } from "./mobile-auth";
const owner = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
const time = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const micro = (name: string) => bigint(name, { mode: "number" }).notNull().default(0);
export const turnCommands = pgTable(
  "mobile_turn_commands",
  {
    key: uuid("key").notNull(),
    userId: owner(),
    mac: text("mac").notNull(),
    generationId: text("generation_id").notNull().unique(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    receipt: jsonb("receipt").$type<{ base: number; extra: number; returned: number; net: number; free?: "used" | "returned" }>(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
).enableRLS();

export const aiBudgets = pgTable(
  "ai_budgets",
  {
    pool: text("pool").notNull(),
    month: date("month").notNull(),
    limit: micro("limit_micro"),
    used: micro("used_micro"),
    reserved: micro("reserved_micro"),
    warned: boolean("warned").notNull().default(false),
    stopped: boolean("stopped").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.pool, t.month] }),
    check("budget_positive", sql`${t.used}>=0 and ${t.reserved}>=0 and ${t.limit}>=0`),
  ],
).enableRLS();
export const aiCalls = pgTable(
  "ai_calls",
  {
    key: text("request_key").primaryKey(),
    pool: text("pool").notNull(),
    month: date("month").notNull(),
    kind: text("kind").notNull(),
    generation: text("generation"),
    upper: micro("upper_micro"),
    actual: bigint("actual_micro", { mode: "number" }),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mobile_one_check")
      .on(t.generation)
      .where(sql`${t.kind}='check'`),
  ],
).enableRLS();

export const pushPreferences = pgTable("push_preferences", {
  userId: owner().primaryKey(),
  reply: boolean("reply").notNull().default(false),
}).enableRLS();
export const pushDevices = pgTable("push_devices", {
  family: uuid("family")
    .primaryKey()
    .references(() => mobileSessions.id, { onDelete: "cascade" }),
  userId: owner(),
  install: uuid("install").notNull().unique(),
  digest: text("digest").notNull().unique(),
  encryptedToken: text("encrypted_token"),
  seen: time("seen").notNull().defaultNow(),
}).enableRLS();
export const deliveries = pgTable(
  "mobile_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: owner(),
    key: text("key").notNull(),
    kind: text("kind").notNull(),
    roomId: uuid("room_id").references(() => chatRooms.id, { onDelete: "cascade" }),
    family: uuid("family").references(() => mobileSessions.id, { onDelete: "set null" }),
    workId: uuid("work_id"),
    install: uuid("install"),
    due: time("due").notNull(),
    expires: time("expires").notNull(),
    state: text("state").notNull().default("ready"),
    reservedAt: time("reserved_at"),
    outcomeAt: time("outcome_at"),
    day: date("kst_day"),
    optOutHash: text("opt_out_hash").unique(),
    consentSeq: integer("consent_seq"),
    readSeq: integer("read_seq"),
  },
  (t) => [
    uniqueIndex("mobile_delivery_once").on(t.userId, t.key),
    uniqueIndex("mobile_ad_day")
      .on(t.userId, t.day)
      .where(sql`${t.kind} <> 'reply' and ${t.reservedAt} is not null`),
    index("mobile_dispatch_due").on(t.state, t.due),
  ],
).enableRLS();

export const mobileControls = pgTable(
  "mobile_controls",
  {
    platform: text("platform").primaryKey(),
    minBuild: integer("min_build").notNull().default(1),
    recommendedBuild: integer("recommended_build").notNull().default(1),
    availableBuild: integer("available_build").notNull().default(1),
    turns: boolean("turns").notNull().default(true),
    store: boolean("store").notNull().default(true),
    ads: boolean("ads").notNull().default(false),
    revision: integer("revision").notNull().default(1),
  },
  (t) => [
    check(
      "mobile_build_order",
      sql`${t.minBuild}>=1 and ${t.minBuild}<=${t.recommendedBuild} and ${t.minBuild}<=${t.availableBuild}`,
    ),
  ],
).enableRLS();

export const pushFollows = pgTable(
  "mobile_push_follows",
  {
    userId: owner(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.creatorId] })],
).enableRLS();
