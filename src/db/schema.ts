import {
  boolean,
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

/*
 * Postgres 방언으로만 작성한다. 로컬에서는 PGlite, 운영에서는 Supabase 등
 * 표준 Postgres에 같은 스키마·마이그레이션을 그대로 적용할 수 있다.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ── Better Auth 핵심 테이블 ─────────────────────────────────────────────

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  // 앱 전용 필드 (Better Auth additionalFields와 동기화)
  role: text("role").notNull().default("user"),
  bio: text("bio").notNull().default(""),
  points: integer("points").notNull().default(0),
  /** 실제 본인인증 연동 전까지는 관리자만 설정할 수 있다 */
  adultVerified: boolean("adult_verified").notNull().default(false),
  showAdult: boolean("show_adult").notNull().default(false),
  /** 콘텐츠 추천 성향: all | female | male */
  preferredGender: text("preferred_gender").notNull().default("all"),
  ...timestamps,
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// ── 캐릭터 ──────────────────────────────────────────────────────────────

export type CharacterImage = {
  id: string;
  url: string;
  /** 감정 라벨. AI가 응답 상태줄에 이 라벨을 쓰면 해당 이미지를 보여준다 */
  emotion: string;
};

export type CharacterDetails = {
  gender?: string;
  age?: string;
  height?: string;
  weight?: string;
  job?: string;
  appearance?: string;
  personality?: string;
  speechStyle?: string;
  likes?: string;
  dislikes?: string;
  interests?: string;
};

export type StartingScenario = {
  id: string;
  title: string;
  /** 첫 상황 (지문) */
  situation: string;
  /** 캐릭터의 첫 대사 */
  firstMessage: string;
  /** 시작 날짜/시간 표시 */
  date: string;
  location: string;
  /** 사용자에게 보여주는 플레이 가이드 */
  playGuide: string;
  /** 첫 턴에 보여줄 추천 답변 */
  replySuggestions: string[];
};

export type KeywordBook = {
  id: string;
  /** 최근 대화에 이 키워드 중 하나라도 등장하면 content를 프롬프트에 주입한다 */
  keywords: string[];
  content: string;
};

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const characters = pgTable(
  "characters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull().default(""),
    /** 캐릭터 소개 (목록·프로필에 노출) */
    description: text("description").notNull().default(""),
    /** 캐릭터 설정 (시스템 프롬프트 본문) */
    systemPrompt: text("system_prompt").notNull().default(""),
    details: jsonb("details").$type<CharacterDetails>().notNull().default({}),
    images: jsonb("images").$type<CharacterImage[]>().notNull().default([]),
    scenarios: jsonb("scenarios").$type<StartingScenario[]>().notNull().default([]),
    keywordBooks: jsonb("keyword_books").$type<KeywordBook[]>().notNull().default([]),
    /** 제작자 코멘트 */
    creatorComment: text("creator_comment").notNull().default(""),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    /** draft | published */
    status: text("status").notNull().default("draft"),
    /** public | private | link */
    visibility: text("visibility").notNull().default("public"),
    /** all | female | male */
    targetGender: text("target_gender").notNull().default("all"),
    isAdult: boolean("is_adult").notNull().default(false),
    isOfficial: boolean("is_official").notNull().default(false),
    recommendedModel: text("recommended_model"),
    chatCount: integer("chat_count").notNull().default(0),
    likeCount: integer("like_count").notNull().default(0),
    commentCount: integer("comment_count").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("characters_creator_idx").on(t.creatorId),
    index("characters_listing_idx").on(t.status, t.visibility, t.chatCount),
    index("characters_published_idx").on(t.publishedAt),
  ],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const characterTags = pgTable(
  "character_tags",
  {
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.tagId] }), index("character_tags_tag_idx").on(t.tagId)],
);

export const likes = pgTable(
  "likes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.characterId] })],
);

export const follows = pgTable(
  "follows",
  {
    followerId: text("follower_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    followingId: text("following_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.followerId, t.followingId] }), index("follows_following_idx").on(t.followingId)],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comments_character_idx").on(t.characterId, t.createdAt)],
);

// ── 대화 ────────────────────────────────────────────────────────────────

export const personas = pgTable(
  "personas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("personas_user_idx").on(t.userId)],
);

export const chatRooms = pgTable(
  "chat_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    /** characters.scenarios 의 인덱스 */
    scenarioIndex: integer("scenario_index").notNull().default(0),
    personaId: uuid("persona_id").references(() => personas.id, { onDelete: "set null" }),
    /** 유저노트: 매 턴 프롬프트에 포함되는 사용자 메모 */
    userNote: text("user_note").notNull().default(""),
    modelId: text("model_id"),
    messageCount: integer("message_count").notNull().default(0),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index("chat_rooms_user_idx").on(t.userId, t.lastMessageAt),
    index("chat_rooms_character_idx").on(t.characterId),
  ],
);

export type MessageMeta = {
  date?: string;
  location?: string;
  emotion?: string;
};

export const messages = pgTable(
  "messages",
  {
    /** 클라이언트(useChat)와 공유하는 메시지 ID */
    id: text("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    /** user | assistant */
    role: text("role").notNull(),
    content: text("content").notNull(),
    /** 재생성으로 만들어진 이전 답변들 (content 포함 전체 후보) */
    variants: jsonb("variants").$type<string[]>().notNull().default([]),
    meta: jsonb("meta").$type<MessageMeta>().notNull().default({}),
    modelId: text("model_id"),
    cost: integer("cost").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_room_idx").on(t.roomId, t.createdAt)],
);

// ── 모델 카탈로그 · 포인트 ──────────────────────────────────────────────

export const aiModels = pgTable("ai_models", {
  /** Venice 모델 ID (예: claude-sonnet-5-5) */
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** free | standard | premium */
  tier: text("tier").notNull().default("standard"),
  /** 메시지 1회당 차감되는 드립(포인트) */
  cost: integer("cost").notNull().default(1),
  enabled: boolean("enabled").notNull().default(true),
  isDefault: boolean("is_default").notNull().default(false),
  supportsReasoning: boolean("supports_reasoning").notNull().default(false),
  contextTokens: integer("context_tokens").notNull().default(128000),
  maxOutputTokens: integer("max_output_tokens").notNull().default(4096),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
});

export const pointTransactions = pgTable(
  "point_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 양수: 적립, 음수: 사용 */
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    /** signup | checkin | charge | chat | refund | admin */
    type: text("type").notNull(),
    description: text("description").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("point_tx_user_idx").on(t.userId, t.createdAt)],
);

export const checkIns = pgTable(
  "check_ins",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** KST 기준 YYYY-MM-DD */
    day: text("day").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

// ── 운영 ────────────────────────────────────────────────────────────────

export const banners = pgTable("banners", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull().default(""),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  imageUrl: text("image_url"),
  href: text("href").notNull().default("/"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** character | comment | message */
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reports_unique_idx").on(t.reporterId, t.targetType, t.targetId)],
);

export type User = typeof user.$inferSelect;
export type Character = typeof characters.$inferSelect;
export type ChatRoom = typeof chatRooms.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type AiModel = typeof aiModels.$inferSelect;
export type Persona = typeof personas.$inferSelect;
