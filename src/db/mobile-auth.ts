import { sql } from "drizzle-orm";
import {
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
import { account, user } from "./schema";

const time = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const key = () => uuid("id").defaultRandom().primaryKey();
const created = () => time("created_at").notNull().defaultNow();
const uid = () =>
  text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const ageBands = ["under15", "15_18", "19_plus"] as const;
export const consentTopics = ["chat_memory", "image", "voice", "ad", "night"] as const;
export const consentActions = ["allow", "refuse", "revoke"] as const;
export const mobileScopes = ["guest", "member", "withdrawal"] as const;
export const platforms = ["ios", "android"] as const;

// 웹의 user 전체 조회나 Better Auth 반환값에 계정 증명과 동의 추적자가 추가되지 않도록 분리한다.
export const mobileAccounts = pgTable(
  "mobile_accounts",
  {
    userId: uid().primaryKey(),
    subject: uuid("subject").notNull().defaultRandom().unique(),
    ageBand: text("age_band", { enum: ageBands }),
    ageSource: text("age_source", { enum: ["declared", "verified"] }),
    checkedAt: time("checked_at"),
    validUntil: time("valid_until"),
    ageRev: integer("age_rev").default(0).notNull(),
    createdAt: created(),
  },
  (t) => [
    check(
      "mobile_age_complete",
      sql`(
    (${t.ageBand} is null and ${t.ageSource} is null and ${t.checkedAt} is null and ${t.validUntil} is null)
    or (${t.ageBand} is not null and ${t.ageBand} in ('under15','15_18','19_plus')
        and ${t.ageSource} is not null and ${t.ageSource} in ('declared','verified') and ${t.checkedAt} is not null)
  )`,
    ),
  ],
).enableRLS();

export const mobileInstalls = pgTable(
  "mobile_installs",
  {
    id: key(),
    realm: text("realm").notNull(),
    proofHash: text("proof_hash").notNull().unique(),
    platform: text("platform", { enum: platforms }).notNull(),
    epoch: integer("epoch").default(0).notNull(),
    disabledAt: time("disabled_at"),
    createdAt: created(),
  },
  (t) => [check("mobile_install_platform", sql`${t.platform} in ('ios','android')`)],
).enableRLS();

export const mobileSessions = pgTable(
  "mobile_sessions",
  {
    id: key(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    install: uuid("install")
      .notNull()
      .references(() => mobileInstalls.id, { onDelete: "cascade" }),
    realm: text("realm").notNull(),
    build: integer("build").notNull(),
    scope: text("scope", { enum: mobileScopes }).notNull(),
    epoch: integer("epoch").notNull(),
    revokeHash: text("revoke_hash").notNull().unique(),
    expiresAt: time("expires_at").notNull(),
    revokedAt: time("revoked_at"),
    createdAt: created(),
  },
  (t) => [
    check(
      "mobile_session_scope",
      sql`(${t.scope} = 'guest' and ${t.userId} is null)
    or (${t.scope} in ('member','withdrawal') and ${t.userId} is not null)`,
    ),
    uniqueIndex("mobile_session_active")
      .on(t.install)
      .where(sql`${t.revokedAt} is null`),
    index("mobile_session_user").on(t.userId, t.revokedAt),
    index("mobile_session_expiry").on(t.expiresAt),
  ],
).enableRLS();

const family = () =>
  uuid("family")
    .notNull()
    .references(() => mobileSessions.id, { onDelete: "cascade" });

export const mobileSecrets = pgTable(
  "mobile_secrets",
  {
    id: key(),
    family: family(),
    kind: text("kind", { enum: ["access", "refresh", "view"] }).notNull(),
    digest: text("digest").notNull().unique(),
    csrfHash: text("csrf_hash"),
    expiresAt: time("expires_at").notNull(),
    usedAt: time("used_at"),
    rotationKey: uuid("rotation_key"),
    createdAt: created(),
  },
  (t) => [
    check(
      "mobile_secret_kind",
      sql`(${t.kind} in ('access','refresh') and ${t.csrfHash} is null)
    or (${t.kind} = 'view' and ${t.csrfHash} is not null)`,
    ),
    uniqueIndex("mobile_refresh_active")
      .on(t.family)
      .where(sql`${t.kind} = 'refresh' and ${t.usedAt} is null`),
    index("mobile_secret_family").on(t.family, t.kind, t.expiresAt),
  ],
).enableRLS();

export const mobileTickets = pgTable(
  "mobile_tickets",
  {
    id: key(),
    family: family(),
    purpose: text("purpose", { enum: ["view", "login", "callback", "reauth", "identity", "confirmation"] }).notNull(),
    digest: text("digest").notNull().unique(),
    challenge: text("challenge").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    expiresAt: time("expires_at").notNull(),
    consumedAt: time("consumed_at"),
    createdAt: created(),
  },
  (t) => [
    check("mobile_ticket_purpose", sql`${t.purpose} in ('view','login','callback','reauth','identity','confirmation')`),
    index("mobile_ticket_expiry").on(t.expiresAt),
    index("mobile_ticket_family").on(t.family),
  ],
).enableRLS();

export const consentManifests = pgTable("consent_manifests", {
  hash: text("hash").primaryKey(),
  topic: text("topic", { enum: consentTopics }).notNull(),
  copyVersion: text("copy_version").notNull(),
  recipients: jsonb("recipients").$type<string[]>().notNull(),
  purposes: jsonb("purposes").$type<string[]>().notNull(),
  fields: jsonb("fields").$type<string[]>().notNull(),
  createdAt: created(),
}).enableRLS();

export const consentEvents = pgTable(
  "consent_events",
  {
    id: key(),
    userId: uid(),
    subject: uuid("subject").notNull(),
    topic: text("topic", { enum: consentTopics }).notNull(),
    action: text("action", { enum: consentActions }).notNull(),
    manifestHash: text("manifest_hash")
      .notNull()
      .references(() => consentManifests.hash),
    channel: text("channel", { enum: ["native", "view", "web", "unsubscribe", "withdrawal"] }).notNull(),
    seq: integer("seq").notNull(),
    noticeDue: time("notice_due"),
    notifiedAt: time("notified_at"),
    confirmDue: time("confirm_due"),
    createdAt: created(),
  },
  (t) => [
    check(
      "consent_event_choice",
      sql`${t.topic} in ('chat_memory','image','voice','ad','night')
    and ${t.action} in ('allow','refuse','revoke') and ${t.seq} > 0`,
    ),
    uniqueIndex("consent_event_order").on(t.subject, t.topic, t.seq),
    index("consent_event_user").on(t.userId),
    index("consent_event_notice")
      .on(t.noticeDue)
      .where(sql`${t.notifiedAt} is null`),
  ],
).enableRLS();

export const consentHeads = pgTable(
  "consent_heads",
  {
    userId: uid(),
    topic: text("topic", { enum: consentTopics }).notNull(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => consentEvents.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.topic] })],
).enableRLS();

// 탈퇴 대기 중에만 철회 작업을 보관한다. 계정 삭제 시 작업도 함께 파기한다.
export const oauthRevocations = pgTable(
  "oauth_revocations",
  {
    id: key(),
    userId: uid(),
    provider: text("provider", { enum: ["google", "kakao", "apple"] }).notNull(),
    sealed: text("sealed").notNull(),
    attempts: integer("attempts").notNull().default(0),
    dueAt: time("due_at").notNull().defaultNow(),
    expiresAt: time("expires_at").notNull(),
  },
  (t) => [
    check("oauth_revocations_provider", sql`${t.provider} in ('google','kakao','apple')`),
    index("oauth_revocations_user").on(t.userId),
    index("oauth_revocations_due").on(t.dueAt),
    index("oauth_revocations_expiry").on(t.expiresAt),
  ],
).enableRLS();

// Apple 알림 원문·이메일·JWT를 저장하지 않고 연결 행별 최신 처리 시각만 둔다.
export const appleLoginState = pgTable("apple_login_state", {
  account: text("account")
    .primaryKey()
    .references(() => account.id, { onDelete: "cascade" }),
  relayDisabled: time("relay_disabled"),
  relayUpdated: time("relay_updated"),
  revoked: time("revoked"),
  deleted: time("deleted"),
}).enableRLS();
