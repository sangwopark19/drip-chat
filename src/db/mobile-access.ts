import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
import { characters, chatRooms, messages, user, type Character, type WorldSnapshot } from "./schema";

const time = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const created = () => time("created_at").notNull().defaultNow();
const id = () => uuid("id").primaryKey().defaultRandom();
const owner = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
const room = () =>
  uuid("room_id")
    .notNull()
    .references(() => chatRooms.id, { onDelete: "cascade" });

/** 원본과 승인본은 분리한다. 이 자료를 그대로 독자에게 내보내지 않는다. */
export type WorkSource = Pick<
  Character,
  | "name"
  | "description"
  | "tagline"
  | "systemPrompt"
  | "systemTemplate"
  | "details"
  | "aiSummary"
  | "keywordBooks"
  | "cast"
  | "chatSettings"
  | "recommendedModel"
  | "worldId"
  | "scenarios"
  | "images"
  | "coverImage"
  | "pairing"
  | "nonCommercial"
  | "creatorId"
> & { world: WorldSnapshot | null; tags: string[] };

export const workVersions = pgTable(
  "work_versions",
  {
    id: id(),
    workId: uuid("work_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    source: jsonb("source").$type<WorkSource>().notNull(),
    digest: text("digest").notNull(),
    policy: text("policy").notNull(),
    state: text("state", { enum: ["pending", "approved", "limited", "rejected", "stale"] })
      .notNull()
      .default("pending"),
    active: boolean("active").notNull().default(false),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("work_versions_work_number").on(t.workId, t.number),
    uniqueIndex("work_versions_live")
      .on(t.workId)
      .where(sql`${t.active}`),
    index("work_versions_queue").on(t.state, t.createdAt),
    check(
      "work_versions_valid",
      sql`${t.number} > 0 and ${t.state} in ('pending','approved','limited','rejected','stale')
    and (not ${t.active} or ${t.state} = 'approved')`,
    ),
  ],
).enableRLS();

export const reviewDecisions = pgTable(
  "mobile_review_decisions",
  {
    id: id(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => workVersions.id, { onDelete: "cascade" }),
    actor: text("actor").references(() => user.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    verdict: text("verdict").notNull(),
    applied: boolean("applied").notNull(),
    createdAt: created(),
  },
  (t) => [index("mobile_review_by_version").on(t.versionId, t.createdAt)],
).enableRLS();

/** 파일 수명은 승인 대기와 현재 공개 버전 모두에 의존한다. */
export const versionAssets = pgTable(
  "version_assets",
  {
    versionId: uuid("version_id")
      .notNull()
      .references(() => workVersions.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.url] }), index("version_assets_by_url").on(t.url)],
).enableRLS();

/** 구버전이 만든 방은 판정 행이 없으면 제외한다. 성인 이력은 true → false 전환 금지. */
export const roomClassifications = pgTable("room_classifications", {
  roomId: room().primaryKey(),
  adultSeen: boolean("adult_seen").notNull(),
  scenarioKey: text("scenario_key"),
  alias: text("alias"),
  memoryDigest: text("memory_digest"),
  memoryPolicy: text("memory_policy"),
  createdAt: created(),
}).enableRLS();

export const messageChecks = pgTable(
  "mobile_message_checks",
  {
    messageId: text("message_id")
      .primaryKey()
      .references(() => messages.id, { onDelete: "cascade" }),
    roomId: room(),
    version: uuid("version").notNull().defaultRandom(),
    digest: text("digest").notNull(),
    policy: text("policy").notNull(),
    createdAt: created(),
  },
  (t) => [index("mobile_checked_in_room").on(t.roomId)],
).enableRLS();

export const roomPositions = pgTable(
  "room_positions",
  {
    userId: owner(),
    install: uuid("install").notNull(),
    roomId: room(),
    messageId: text("message_id").references(() => messages.id, { onDelete: "set null" }),
    offset: integer("offset").notNull(),
    seq: integer("seq").notNull(),
    readSeq: integer("read_seq").notNull(),
    foreground: boolean("foreground").notNull(),
    heartbeat: time("heartbeat").notNull().defaultNow(),
    rev: integer("rev").notNull().default(1),
    createdAt: created(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.install, t.roomId] }),
    check("room_positions_valid", sql`${t.seq} >= 0 and ${t.readSeq} >= 0 and ${t.rev} > 0`),
    index("room_positions_active").on(t.roomId, t.foreground, t.heartbeat),
  ],
).enableRLS();

export const sceneIntents = pgTable(
  "mobile_scene_intents",
  {
    digest: text("digest").primaryKey(),
    install: uuid("install").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => workVersions.id, { onDelete: "cascade" }),
    key: text("scene_key").notNull(),
    expiresAt: time("expires_at").notNull(),
    consumedAt: time("consumed_at"),
    roomId: uuid("room_id").references(() => chatRooms.id, { onDelete: "cascade" }),
    requestHash: text("request_hash"),
    createdAt: created(),
  },
  (t) => [index("mobile_scene_expiry").on(t.expiresAt)],
).enableRLS();

/** 구형 reports의 실시간 주변 대화 조회 대상과 분리한, 제출 시점의 암호화된 신고 사본. */
export const messageCases = pgTable(
  "message_cases",
  {
    id: id(),
    userId: owner(),
    target: text("target").notNull(),
    version: text("version").notNull(),
    reason: text("reason").notNull(),
    sealed: text("sealed"),
    assignee: text("assignee").references(() => user.id, { onDelete: "set null" }),
    closedAt: time("closed_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("message_case_version").on(t.userId, t.target, t.version),
    index("message_case_open").on(t.closedAt, t.createdAt),
    check("message_case_purged", sql`(${t.sealed} is null) = (${t.closedAt} is not null)`),
  ],
).enableRLS();

export const evidenceAudit = pgTable(
  "evidence_audit",
  {
    id: id(),
    caseRef: uuid("case_ref").notNull(),
    actor: text("actor").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    createdAt: created(),
  },
  (t) => [index("evidence_audit_case").on(t.caseRef, t.createdAt)],
).enableRLS();
