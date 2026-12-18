import type { SpendResult } from "@/lib/points";
import { sql } from "drizzle-orm";
import { check, jsonb, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { messageChecks, workVersions } from "./mobile-access";
import { chatRooms, user } from "./schema";

const owner = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
const created = () => timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow();

export const mediaJobs = pgTable(
  "mobile_media_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: owner(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    workVersion: uuid("work_version")
      .notNull()
      .references(() => workVersions.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .notNull()
      .references(() => messageChecks.messageId, { onDelete: "cascade" }),
    version: uuid("version").notNull(),
    kind: text("kind", { enum: ["scene", "voice", "suggest"] }).notNull(),
    state: text("state", { enum: ["done", "rejected"] }).notNull(),
    mediaRef: uuid("media_ref").unique(),
    policy: text("policy").notNull(),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("mobile_media_source").on(t.userId, t.messageId, t.version, t.kind, t.workVersion, t.policy),
    index("mobile_media_album").on(t.userId, t.roomId),
    check(
      "mobile_media_result",
      sql`${t.kind} in ('scene','voice','suggest') and ${t.state} in ('done','rejected')
    and ((${t.state}='done' and ${t.kind}<>'suggest') = (${t.mediaRef} is not null))`,
    ),
  ],
).enableRLS();

// 편집으로 미디어가 사라져도 예전 요청이 새 작업으로 다시 실행되지 않게 한다.
export const mediaReceipts = pgTable(
  "mobile_media_receipts",
  {
    userId: owner(),
    key: uuid("key").notNull(),
    jobId: uuid("job_id").references(() => mediaJobs.id, { onDelete: "set null" }),
    digest: text("digest").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] }), index("mobile_media_receipt_job").on(t.jobId)],
).enableRLS();

// 앱 결과는 암호화한 뒤 RLS 테이블에서만 제공한다. 원문 판정 삭제 시 함께 삭제한다.
export const mediaPayloads = pgTable("mobile_media_payloads", {
  jobId: uuid("job_id")
    .primaryKey()
    .references(() => mediaJobs.id, { onDelete: "cascade" }),
  sealed: text("sealed").notNull(),
}).enableRLS();

// 원문이나 방을 삭제해도 환불은 완료해야 하므로 job FK를 두지 않는다.
// 음성은 같은 토큰의 기존 speech_reservations에 차감 내역을 보관한다.
export const mediaPending = pgTable(
  "mobile_media_pending",
  {
    jobId: uuid("job_id").primaryKey(),
    userId: owner(),
    spent: jsonb("spent").$type<SpendResult>(),
    speech: text("speech_id"),
    counters: jsonb("counters").$type<string[]>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("mobile_media_pending_expiry").on(t.expiresAt)],
).enableRLS();

// 업로드 원본과 EXIF는 저장하지 않는다. 소유권·작품 판정을 확인한 요청만 복호화한다.
export const mobileCovers = pgTable(
  "mobile_covers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: owner(),
    policy: text("policy").notNull(),
    sealed: text("sealed").notNull(),
    createdAt: created(),
  },
  (t) => [index("mobile_covers_owner").on(t.userId, t.createdAt)],
).enableRLS();
