import type { ReplyFormat, ReplyLayout, ReplyLayouts } from "@/lib/reply-layout";
import type { GameLimits } from "@/lib/game";
import type { GameConfig } from "@/lib/validation/game";
import type { SpendResult } from "@/lib/points";
import type { SajuResult } from "@/lib/fortune/saju";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * Postgres 방언으로만 작성한다. 로컬에서는 PGlite, 운영에서는 Supabase 등
 * 표준 Postgres에 같은 스키마·마이그레이션을 그대로 적용할 수 있다.
 *
 * 모든 테이블에 .enableRLS()를 붙이고 정책은 두지 않는다. 앱은 RLS를 우회하는 소유자 역할(postgres)로만 접속하고,
 * Supabase Data API(anon·authenticated 역할의 REST·GraphQL)에는 어떤 행도 보이지 않아야 한다.
 * 새 테이블에도 붙인다(schema.test.ts와 CI 마이그레이션 리허설이 확인한다).
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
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
  /**
   * 휴대폰 본인확인 전환 전 관리자 승인 표시. 법정 확인 수단이 아니라 성인 판정에 쓰지 않는다(adultVerifiedAt 참고).
   * 전환이 끝나면 지운다.
   */
  adultVerified: boolean("adult_verified").notNull().default(false),
  showAdult: boolean("show_adult").notNull().default(false),
  /**
   * 마지막으로 휴대폰 본인확인으로 만 19세 이상임을 확인한 시각. 확인 후 1년까지만 성인으로 본다
   * (청소년보호법 시행령 제17조제2항, lib/identity/policy.ts)
   */
  adultVerifiedAt: timestamp("adult_verified_at", { withTimezone: true, precision: 3 }),
  /** 제작용 휴대폰 본인확인 시각. 성인 인증으로 이미 본인확인한 계정은 adultVerifiedAt으로도 인정한다. */
  creatorVerifiedAt: timestamp("creator_verified_at", { withTimezone: true, precision: 3 }),
  /** 도입 전에 작품을 저장했던 계정. 제작만 유예하고 현금 정산에는 적용하지 않는다. */
  creatorVerificationDeferred: boolean("creator_verification_deferred").notNull().default(false),
  /** 본인확인 중복가입확인정보(DI)를 서버 비밀값으로 해시한 값. 인증 목적과 관계없이 한 명의는 한 계정에만 연결한다. */
  identityHash: text("identity_hash").unique(),
  /** identityHash를 만든 본인확인 업체. DI는 업체(사이트 계약)마다 달라 같은 업체끼리만 대조한다 */
  identityProvider: text("identity_provider"),
  /** @deprecated 2026-10 BL·HL 전환 전 추천 성향(all | female | male). preferredPairing을 쓴다 */
  preferredGender: text("preferred_gender").notNull().default("all"),
  /** 추천 관계 장르: all | bl | hl | gl (lib/pairing.ts) */
  preferredPairing: text("preferred_pairing").notNull().default("all"),
  /** 제작자 수익(스타) 잔액 */
  stars: integer("stars").notNull().default(0),
  /** 제작자 클럽 등급 (lib/creator.ts CREATOR_GRADES) */
  creatorGrade: text("creator_grade").notNull().default("none"),
  /**
   * 파운딩 제작자(정책안 v2.8 3.6, lib/founding.ts): '' 아님 | active | resting(3개월 연속 활동 없음, 다시 활동하면 다음 달 1일 복구)
   * | revoked(중대 위반 제재). active와, 클로즈베타 기수(founding_cohort 1)의 resting에 배분율 +3%p(lib/creator-rates.ts hasFoundingRateBonus).
   * 클로즈베타 기수는 월간 유지 판정을 하지 않는다(2026-11-06 최소 정산액 면제는 없앰)
   */
  foundingStatus: text("founding_status").notNull().default(""),
  foundingSince: timestamp("founding_since", { withTimezone: true, precision: 3 }),
  /** 파운딩 기수 (1 = 클로즈베타 1기). 없으면 출시 뒤 선착순 */
  foundingCohort: integer("founding_cohort"),
  /** 매월 1일 판정에서 연속으로 활동 조건을 채우지 못한 개월 수 */
  foundingMissMonths: integer("founding_miss_months").notNull().default(0),
  /** 아른 클럽 등급(lib/club-tiers.ts CLUB_TIERS). 최근 90일 실결제로 오르고, 월 1회 심사에서 1개월 유예 뒤 한 단계씩 내려간다 */
  clubTier: text("club_tier").notNull().default("knight"),
  /** 역대 최고 등급 (본인 프로필의 평생 배지, 승급 축하 보상 기준) */
  clubBestTier: text("club_best_tier").notNull().default("knight"),
  /** 지난 월간 심사에서 등급 기준에 못 미쳐 유예 중인지 (다음 심사에서도 못 미치면 한 단계 내려간다) */
  clubGrace: boolean("club_grace").notNull().default(false),
  /** 다른 이용자에게 '서포터' 배지를 보일지 (남작 이상, 본인 동의) */
  supporterBadge: boolean("supporter_badge").notNull().default(false),
  /** 마지막으로 대화·출석한 시각 (웰컴백 판정, 1시간 단위로 갱신) */
  lastActiveAt: timestamp("last_active_at", { withTimezone: true, precision: 3 }),
  /** 웰컴백(14일 이상 미접속 뒤 복귀) 혜택이 끝나는 시각 */
  welcomeBackUntil: timestamp("welcome_back_until", { withTimezone: true, precision: 3 }),
  /** 이번 미접속 기간에 복귀 알림을 보낸 시각 (한 번만 보낸다) */
  welcomeBackNotifiedAt: timestamp("welcome_back_notified_at", { withTimezone: true, precision: 3 }),
  /** 닉네임 옆에 보여줄 대표 배지 ID */
  representativeBadge: text("representative_badge"),
  referralCode: text("referral_code").unique(),
  /** 가입할 때 들고 온 유입 코드(마케팅 링크 ?ref=<코드>, lib/signup-ref.ts). 한 번만 남기고 바꾸지 않는다. 없으면 빈 글 */
  signupRef: text("signup_ref").notNull().default(""),
  marketingConsent: boolean("marketing_consent").notNull().default(false),
  /** 알림 종류별 수신 여부. 키가 없으면 수신 */
  notificationPrefs: jsonb("notification_prefs").$type<Record<string, boolean>>().notNull().default({}),
  /** 이 시각 이후 공지가 있으면 '새 공지'로 표시 */
  lastNoticeReadAt: timestamp("last_notice_read_at", { withTimezone: true, precision: 3 }),
  /** 운영 정책 위반 시 이용 정지 기한과 사유 */
  suspendedUntil: timestamp("suspended_until", { withTimezone: true, precision: 3 }),
  suspendReason: text("suspend_reason").notNull().default(""),
  /** 탈퇴 신청 시각. 값이 있으면 탈퇴 대기(로그인해도 대기 화면만), WITHDRAWAL_GRACE_DAYS 뒤 정기 작업이 지운다 (lib/withdrawal.ts) */
  deletionRequestedAt: timestamp("deletion_requested_at", { withTimezone: true, precision: 3 }),
  /** 탈퇴 사유. 계정을 지울 때 탈퇴 이력(deleted_accounts)으로 옮긴다 */
  deletionReason: text("deletion_reason").notNull().default(""),
  /** 기본 프로필: 생년월일(YYYY-MM-DD), 성별, 캐릭터가 나를 인식할 상세정보 */
  birthDate: text("birth_date"),
  gender: text("gender").notNull().default(""),
  profileDetail: text("profile_detail").notNull().default(""),
  termsAgreedAt: timestamp("terms_agreed_at", { withTimezone: true, precision: 3 }),
  marketingConsentAt: timestamp("marketing_consent_at", { withTimezone: true, precision: 3 }),
  /** 야간(21~08시) 마케팅 수신 */
  nightConsent: boolean("night_consent").notNull().default(false),
  ...timestamps,
}).enableRLS();

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("session_user_idx").on(t.userId)],
).enableRLS();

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
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true, precision: 3 }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true, precision: 3 }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [index("account_user_idx").on(t.userId)],
).enableRLS();

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
).enableRLS();

/** Better Auth 요청 제한 카운터 (서버리스 인스턴스 간 공유) */
export const authRateLimit = pgTable("auth_rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
}).enableRLS();

// ── 캐릭터 ──────────────────────────────────────────────────────────────

export type CharacterImage = {
  id: string;
  url: string;
  /** 감정 라벨. AI가 응답 상태줄에 이 라벨을 쓰면 해당 이미지를 보여준다 */
  emotion: string;
  /** 비공개 에셋: 프로필에 보이지 않고, 대화 중 등장하면 그 채팅방에서 해금된다 */
  hidden?: boolean;
  /** 이미지 코드. AI가 답변 본문에 img:코드 를 쓰면 그 자리에 이 이미지를 보여준다 (lib/chat-markdown.ts) */
  code?: string;
  /**
   * 누구의 이미지인지 (lib/cast-assets.ts). 인물 카드 ID면 그 인물(대화에서 그 인물이 말할 때 얼굴), MAIN_CAST_ID면 캐릭터 본인,
   * 없으면 미분류다. 인물에 분류한 이미지는 캐릭터 본인의 감정 이미지로 쓰지 않는다. jsonb 안의 키라 마이그레이션이 없다
   */
  castId?: string;
  /**
   * 대화방 얼굴(원)에 보일 부분 (lib/face-frame.ts). 없으면 기본 위치(가로 가운데·세로 위 끝)다.
   * 파일은 그대로 두고 CSS로만 자른다. jsonb 안의 키라 마이그레이션이 없고, 주소가 바뀌면 제작 화면이 지운다
   */
  face?: import("@/lib/face-frame").FaceFrame;
};

/**
 * 캐릭터 상세 정보 (투킷 제작 화면, 2026-10-30). 프로필에 보이는 정보로, AI 답변에는 쓰지 않는다.
 * 칩 목록은 이전 문자열 항목(job·likes·dislikes·interests)과 키를 나눠, 이전 코드로 되돌려도 깨지지 않게 했다.
 */
export type CharacterDetails = {
  /** 이전 캐릭터 정보 (1,000자). 편집기에 불러올 때 작품 소개로 합친다 */
  info?: string;
  height?: string;
  weight?: string;
  jobs?: string[];
  interestTags?: string[];
  likeTags?: string[];
  dislikeTags?: string[];
  /**
   * 첫 대화 날짜·장소 (2026-10-30~12 형식). 지금은 시작 상황마다 저장하고(StartingScenario.date·location), 이 값은 기본 시작 설정 값을
   * 그대로 둔다(이전 코드 호환). 날짜·장소 키가 없는 예전 임시 저장을 불러올 때 시작 설정을 채운다
   */
  date?: string;
  location?: string;
  /**
   * @deprecated 2026-10-30 개편 전 항목(AI 프롬프트의 캐릭터 정보로 보냈다). 새 편집 화면은 이 값들을 상세 프롬프트 앞으로 옮기고
   * 저장하면 지운다. 아직 다시 저장하지 않은 캐릭터는 프롬프트가 계속 읽는다.
   */
  gender?: string;
  age?: string;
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
  /** 시작 설정 이름 */
  title: string;
  /** 첫 상황 (지문) */
  situation: string;
  /** 캐릭터의 첫 대사 */
  firstMessage: string;
  /** 시작 날짜·시간 (AI 시작 시점, 첫 답변의 날짜·장소 칩). 2026-12부터 시작 설정마다 따로 정한다 */
  date: string;
  location: string;
  /** 사용자에게 보여주는 플레이 가이드 */
  playGuide: string;
  recommendedPersonas?: { name: string; description: string }[];
  /** 첫 턴에 보여줄 추천 답변 */
  replySuggestions: string[];
  /** 시작 장면에 나오는 인물 카드 ID (characters.cast). 없으면 저장하지 않는다 */
  castIds?: string[];
  /** 첫 대사를 말하는 인물 카드 ID. 없으면 캐릭터 본인이 말한다 */
  firstSpeakerId?: string;
};

/**
 * 인물 카드 (다인캐·시뮬레이션의 등장인물, 2026-12). 메인 프롬프트(characters.systemPrompt)와 따로 저장한다.
 * 매 턴 전부 보내지 않는다: 이름·별명·한 줄 역할(명단)은 시스템 프롬프트에 늘 넣고, 긴 설정(profile·speech·relations)은
 * 지금 장면에 있는 인물만 턴 문맥에 넣는다(lib/ai/cast.ts selectCast). 로어북과 따로 세고 추가 요금이 없다.
 * 한도는 lib/config.ts CAST_*.
 */
export type CastMember = {
  /** 작품 소개에서만 카드를 숨긴다. 대화 명단·프롬프트는 유지한다. */
  hideOnProfile?: boolean;
  id: string;
  /** 공식 이름. 대사 화자 표시·상태 태그 cast 값에 이 이름을 쓴다 (작품 안에서 겹치지 않는다) */
  name: string;
  /** 별명·호칭. 대화에 나오면 이 인물로 본다 */
  aliases: string[];
  /** 대화에 나오면 이 인물의 카드를 불러올 키워드 (이름·별명이 직접 나오지 않을 때) */
  keywords: string[];
  /** 한 줄 역할. 명단에 늘 들어가고 공개 카드에 보인다 */
  role: string;
  /** 인물 설정 (외모·성격·배경·이 인물만 아는 사실) */
  profile: string;
  /** 말투·대표 대사 */
  speech: string;
  /** 관계와 호칭 */
  relations: string;
  /** 이 인물의 얼굴로 쓸 캐릭터 에셋 ID (characters.images) */
  imageId?: string;
  /** 항상 불러오기: 장면에 없어도 매 턴 카드를 넣는다 */
  pinned?: boolean;
};

export type KeywordBook = {
  id: string;
  /** 관리용 제목 (AI에는 전달하지 않는다) */
  title?: string;
  /** 최근 대화에 이 키워드 중 하나라도 등장하면 content를 프롬프트에 주입한다 */
  keywords: string[];
  content: string;
};

/** 세계관의 내용 한 벌 (이름·설정 글·로어북). worlds.approved가 이 모양으로 승인본을 담는다 */
export type WorldSnapshot = { name: string; prompt: string; keywordBooks: KeywordBook[] };

/** 캐릭터 음성 (Venice TTS 모델·보이스) */
export type CharacterVoice = { model: string; voice: string };

/** 모델별 권장 출력량 (outputLevel은 OUTPUT_MULTIPLIERS 배수, thinkingLevel은 ThinkingEffort) */
export type ModelOutputSetting = { model: string; outputLevel: number; thinkingLevel: string };

/** 권장 최대 출력량 (투킷식, 2026-10-30). bulk는 모든 모델에 같은 값, individual은 models에 있는 모델만 따로 */
export type CharacterModelConfig = {
  mode: "bulk" | "individual";
  outputLevel: number;
  thinkingLevel: string;
  models: ModelOutputSetting[];
};

/**
 * 제작자 단축어 (lib/chat-commands.ts). 독자가 메시지 맨 앞에 /name을 붙여 보내면 그 답변에만 instruction을 특별 지시로 더한다.
 * description은 독자의 "/" 목록에 보이고, instruction은 독자에게 보내지 않는다.
 */
export type CreatorCommand = { template?: string; format?: ReplyFormat; id: string; name: string; description: string; instruction: string };
/**
 * 고정 상태창 항목 시작 값의 출처: 시작 설정(StartingScenario)의 날짜·시간에서 날짜 부분 · 시간 부분 · 장소.
 * 없으면 직접 입력(initial)이다. 2026-12 전에 저장한 항목에는 키가 없다.
 */
export type StatusWindowSource = "date" | "time" | "location";

/**
 * 고정 상태창 항목. hint는 AI에게 주는 값 규칙("0~100 숫자"·"HH:MM"), initial은 첫 장면에 보여 줄 시작 값.
 * source를 정하면 대화를 시작한 시작 설정의 값을 시작 값으로 쓰고, 그 시작 설정에 값이 없을 때만 initial을 쓴다(lib/status-window.ts).
 */
export type StatusWindowField = { id: string; label: string; hint?: string; initial?: string; source?: StatusWindowSource };

/** 고정 상태창 아래에 붙이는 단축어 버튼 묶음. commands는 이 작품 단축어(CreatorCommand)의 id, 누르면 입력창에 그 단축어를 넣는다 */
export type StatusWindowButtonGroup = { id: string; label?: string; commands: string[] };

/**
 * 제작자가 정한 고정 상태창 (lib/status-window.ts). 켜면 답변마다 AI가 항목 값을 채워 대화 화면의 마지막 답변 아래에 보여 준다.
 * buttons: 단축어 버튼 묶음 (2026-12 추가). template: 상태창을 직접 꾸민 HTML (lib/status-template.ts가 허용한 것만 그린다, 2026-12 추가).
 * 둘 다 없으면 이전과 같은 기본 모양이다.
 */
export type StatusWindowConfig = {
  /** 제작자가 입력한 게임의 수치 상한. 서버에서만 만든다. */
  gameLimits?: GameLimits;
  enabled: boolean;
  title?: string;
  fields: StatusWindowField[];
  buttons?: StatusWindowButtonGroup[];
  template?: string;
};

/** 제작자 권장 채팅 설정. modelConfig는 이 캐릭터 대화의 기본값이고, 사용자가 채팅 설정에서 바꿀 수 있다 */
export type CharacterChatSettings = {
  game?: GameConfig;
  modelConfig?: CharacterModelConfig;
  /** 제작자 단축어 (최대 30개, 2026-12 전에는 10개). 없으면 기본 단축어만 쓴다 */
  commands?: CreatorCommand[];
  /** 고정 상태창 (없거나 꺼져 있으면 프롬프트·화면이 이전과 같다) */
  statusWindow?: StatusWindowConfig;
  /** 로어북 적용 개수: 사용자가 늘릴 수 있는 상한 (5~LOREBOOK_MAX_LIMIT) */
  lorebookMax?: number;
  /** 이번 사용자 메시지에서 일치한 항목을 먼저 적용한다. 이전 작품은 목록 순서가 기본이다. */
  prioritizeUserKeywords?: boolean;
  /** @deprecated 2026-10-30 전 답변 길이 단계(1~4). 새 코드는 modelConfig를 쓰고, 이전 코드로 되돌릴 때만 읽힌다 */
  outputLevel?: number;
  /** @deprecated 2026-10-30 전 생각 수준(none·low·medium·high) */
  thinkingLevel?: string;
  /** @deprecated 2026-10-30 전 소설 모드 고정 (제작 화면에서 뺐다) */
  storyMode?: boolean;
};

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
}).enableRLS();

/**
 * 세계관: 제작자가 여러 작품에 함께 쓰는 설정 글과 로어북 (lib/worlds).
 * 작품(characters.world_id)에 연결하면 시스템 프롬프트에 세계관 절이 붙고 세계관 로어북이 작품 로어북 뒤에 이어진다.
 * 제작자 본인만 보고 고치며, 독자에게는 글을 보여 주지 않는다. 고치면 연결한 모든 작품에 바로 반영된다.
 */
export const worlds = pgTable(
  "worlds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 세계관 이름 (시스템 프롬프트 절 제목에 쓴다, WORLD_NAME_MAX) */
    name: text("name").notNull(),
    /** 세계관 설정 글 (AI용, WORLD_PROMPT_MAX). 작품의 상세 프롬프트 한도와 따로 센다 */
    prompt: text("prompt").notNull().default(""),
    /** 세계관 로어북 (작품 로어북과 같은 한도) */
    keywordBooks: jsonb("keyword_books").$type<KeywordBook[]>().notNull().default([]),
    /**
     * 승인본: 독자 대화와 작품 심사에 쓰는 내용 (lib/worlds/review.ts).
     * 만들 때는 처음 내용 그대로다. 공개 작품에 연결한 세계관을 고치면 위의 name·prompt·keywordBooks(제작자가 보는 최신 내용)만 바뀌고,
     * 세계관 심사를 통과한 뒤에 승인본이 최신 내용으로 바뀐다.
     */
    approved: jsonb("approved").$type<WorldSnapshot>().notNull(),
    /** approved(승인본이 최신 내용) · pending(고친 내용 심사 대기) · rejected(고친 내용이 자동 심사에서 반려) */
    reviewStatus: text("review_status").notNull().default("approved"),
    /** 심사 대기·반려 사유 (제작자에게 보인다) */
    reviewNote: text("review_note").notNull().default(""),
    ...timestamps,
  },
  (t) => [index("worlds_creator_idx").on(t.creatorId, t.updatedAt)],
).enableRLS();

export const characters = pgTable(
  "characters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 연결한 세계관 (같은 제작자의 것만, lib/worlds). 세계관을 지우면 연결만 풀린다 */
    worldId: uuid("world_id").references(() => worlds.id, { onDelete: "set null" }),
    name: text("name").notNull().default(""),
    /** 공개 작품 소개. 한 줄 소개가 없으면 목록 카드 글로도 쓴다 */
    description: text("description").notNull().default(""),
    /** 비공개 인물 요약. null은 분리 전 작품에만 쓰며 이때 대화에는 이전 description을 보낸다. 빈 문자열은 의도한 생략이다. */
    aiSummary: text("ai_summary"),
    /** 서식 원문은 편집용. description에는 검색·카드·공유용 일반 글만 저장한다. */
    introDesign: jsonb("intro_design").$type<{ format: "markdown" | "html"; source: string }>(),
    /** 한 줄 소개: 목록 카드의 표지 아래·검색·공유 미리보기에 소개 대신 보인다. AI에는 보내지 않는다 (2026-12, 비우면 소개 앞부분) */
    tagline: text("tagline").notNull().default(""),
    /** 캐릭터 상세 프롬프트 (시스템 프롬프트 본문) */
    systemPrompt: text("system_prompt").notNull().default(""),
    /** 시스템 템플릿: default | roleplay | simulation | custom | custom_plus (lib/system-template.ts) */
    systemTemplate: text("system_template").notNull().default("default"),
    details: jsonb("details").$type<CharacterDetails>().notNull().default({}),
    images: jsonb("images").$type<CharacterImage[]>().notNull().default([]),
    /**
     * 목록 표지(썸네일) 주소: 홈·검색·랭킹 카드와 캐릭터 페이지 첫 그림. 캐릭터가 아닌 그림(제목·장면)도 된다.
     * 비어 있으면 대표 이미지(비공개를 건너뛴 첫 이미지)를 쓴다. 대화방 얼굴은 표지와 상관없이 대표 이미지다 (lib/queries/characters.ts)
     */
    coverImage: text("cover_image").notNull().default(""),
    /** 편집 전용 원본 주소와 조정값. 공개 화면은 images[0]·coverImage 결과만 읽는다. */
    imageCrops: jsonb("image_crops").$type<import("@/lib/image-crop").ImageCrops>(),
    scenarios: jsonb("scenarios").$type<StartingScenario[]>().notNull().default([]),
    keywordBooks: jsonb("keyword_books").$type<KeywordBook[]>().notNull().default([]),
    /** 인물 카드 (메인 프롬프트와 따로 저장, 최대 CAST_MAX명) */
    cast: jsonb("cast").$type<CastMember[]>().notNull().default([]),
    /** 제작자 코멘트 */
    creatorComment: text("creator_comment").notNull().default(""),
    categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
    /**
     * draft | published | withdrawn(제작자 탈퇴 대기: 목록·새 대화에서 빠지고, 철회하면 published로 돌아간다)
     * | deleted(소프트 삭제: 기존 대화방에 '삭제된 캐릭터'로 표시)
     */
    status: text("status").notNull().default("draft"),
    /** public | private | link */
    visibility: text("visibility").notNull().default("public"),
    /** @deprecated 2026-10 BL·HL 전환 전 타깃 성별(all | female | male). pairing을 쓴다 */
    targetGender: text("target_gender").notNull().default("all"),
    /** 관계 장르: hl | bl | gl | both | none, ''는 아직 고르지 않은 초안 (lib/pairing.ts) */
    pairing: text("pairing").notNull().default(""),
    isAdult: boolean("is_adult").notNull().default(false),
    isOfficial: boolean("is_official").notNull().default(false),
    /** 드립 단독 공개 작품 (제작자 수익 배분율 +6%p, 전체 공개 후 30일은 +5%p 더, lib/creator-rates.ts) */
    isExclusive: boolean("is_exclusive").notNull().default(false),
    /** 2차 창작 등 비상업 작품: 보너스 드립·무료 모델로만 대화할 수 있다 */
    nonCommercial: boolean("non_commercial").notNull().default(false),
    /** ok | hidden(운영자 숨김) | violated(정책 위반, 대화 불가) */
    moderation: text("moderation").notNull().default("ok"),
    voice: jsonb("voice").$type<CharacterVoice | null>(),
    /** 단독 공개를 켠 시각 (EXCLUSIVE_LOCK_DAYS 동안 끌 수 없다) */
    exclusiveSince: timestamp("exclusive_since", { withTimezone: true, precision: 3 }),
    /** 등록 심사: pending | approved | rejected. 공개 목록에는 approved만 노출 */
    reviewStatus: text("review_status").notNull().default("approved"),
    /** 제작자에게 보여 주는 심사 사유 (반려 사유·자동 심사 메모). 운영 기록은 admin_actions */
    reviewNote: text("review_note").notNull().default(""),
    chatSettings: jsonb("chat_settings").$type<CharacterChatSettings>().notNull().default({}),
    recommendedModel: text("recommended_model"),
    chatCount: integer("chat_count").notNull().default(0),
    likeCount: integer("like_count").notNull().default(0),
    commentCount: integer("comment_count").notNull().default(0),
    /** 처음 전체 공개한 시각. 비공개·링크 공개로 등록해 둔 동안은 비어 있다 (lib/creator-rates.ts firstPublicAt) */
    publishedAt: timestamp("published_at", { withTimezone: true, precision: 3 }),
    /** 신작 런칭 부스트(정책안 v2.8 3.4): 이 시각까지 홈 '신작 부스트' 섹션에 노출한다. 운영자가 주간 선정으로 켠다 */
    boostUntil: timestamp("boost_until", { withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [
    index("characters_creator_idx").on(t.creatorId),
    index("characters_listing_idx").on(t.status, t.visibility, t.chatCount),
    index("characters_published_idx").on(t.publishedAt),
    index("characters_world_idx").on(t.worldId),
  ],
).enableRLS();

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  /** 운영자가 고른 대표 태그 (탐색 칩) */
  isPrimary: boolean("is_primary").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/** 대표 태그 신설 요청 */
export const tagRequests = pgTable(
  "tag_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    reason: text("reason").notNull().default(""),
    /** pending | approved | rejected */
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [index("tag_requests_status_idx").on(t.status, t.createdAt)],
).enableRLS();

export const characterTags = pgTable(
  "character_tags",
  {
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    /** 태그 연결 시작 시각. 기록 도입 전의 연결은 추측하지 않는다. */
    taggedAt: timestamp("tagged_at", { withTimezone: true, precision: 3 }),
    /** 공모전 태그를 달고 부문 요건을 갖춰 전체 공개 등록한 시각. 심사 대기는 포함한다. */
    enteredAt: timestamp("entered_at", { withTimezone: true, precision: 3 }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.tagId] }), index("character_tags_tag_idx").on(t.tagId)],
).enableRLS();

export const likes = pgTable(
  "likes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.characterId] }), index("likes_character_idx").on(t.characterId, t.createdAt)],
).enableRLS();

export const follows = pgTable(
  "follows",
  {
    followerId: text("follower_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    followingId: text("following_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.followerId, t.followingId] }), index("follows_following_idx").on(t.followingId)],
).enableRLS();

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
    /** 답글이면 원 댓글 ID */
    parentId: uuid("parent_id").references((): AnyPgColumn => comments.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    /** 제작자가 고정한 댓글 */
    pinned: boolean("pinned").notNull().default(false),
    likeCount: integer("like_count").notNull().default(0),
    /** 후원과 함께 남긴 댓글이면 후원 드립 */
    donationAmount: integer("donation_amount").notNull().default(0),
    editedAt: timestamp("edited_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("comments_character_idx").on(t.characterId, t.createdAt), index("comments_parent_idx").on(t.parentId)],
).enableRLS();

export const commentLikes = pgTable(
  "comment_likes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.commentId] })],
).enableRLS();

/** 캐릭터·태그 차단 (사용자 차단은 user_blocks) */
export const contentBlocks = pgTable(
  "content_blocks",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** character | tag */
    kind: text("kind").notNull(),
    /** 캐릭터 ID 또는 태그 이름 */
    value: text("value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.value] })],
).enableRLS();

/** 제작자 게시글 */
export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    images: jsonb("images").$type<string[]>().notNull().default([]),
    /** 성인 이미지·텍스트 포함 */
    isAdult: boolean("is_adult").notNull().default(false),
    pinned: boolean("pinned").notNull().default(false),
    /** ok | hidden */
    moderation: text("moderation").notNull().default("ok"),
    likeCount: integer("like_count").notNull().default(0),
    commentCount: integer("comment_count").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("posts_author_idx").on(t.authorId, t.createdAt)],
).enableRLS();

export const postLikes = pgTable(
  "post_likes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.postId] })],
).enableRLS();

export const postComments = pgTable(
  "post_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    likeCount: integer("like_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("post_comments_post_idx").on(t.postId, t.createdAt)],
).enableRLS();

export const postCommentLikes = pgTable(
  "post_comment_likes",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => postComments.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.commentId] })],
).enableRLS();

/** 캐릭터 임시 저장 내역 (제작 중 스냅샷, 공개 캐릭터의 수정 초안) */
export const characterDrafts = pgTable(
  "character_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 수정 초안이면 원본 캐릭터 */
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "cascade" }),
    name: text("name").notNull().default(""),
    /** 에디터 폼 전체 (lib/validation/character.ts 형식) */
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    ...timestamps,
  },
  (t) => [index("character_drafts_user_idx").on(t.userId, t.updatedAt)],
).enableRLS();

/**
 * 공개 중인 캐릭터를 수정 등록할 때 남기는 업데이트 기록 (투킷 '업데이트 버전 확인', 2026-10-30).
 * fields는 바뀐 항목 키(lib/validation/character.ts의 UPDATE_FIELD_LABELS), comment는 제작자 코멘트.
 */
export const characterUpdates = pgTable(
  "character_updates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    fields: jsonb("fields").$type<string[]>().notNull().default([]),
    comment: text("comment").notNull().default(""),
    /** 팔로워에게 알림을 보냈는지 */
    notified: boolean("notified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("character_updates_character_idx").on(t.characterId, t.createdAt)],
).enableRLS();

export const userBlocks = pgTable(
  "user_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] })],
).enableRLS();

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
    /** female | male | '' (비공개) */
    gender: text("gender").notNull().default(""),
    age: text("age").notNull().default(""),
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("personas_user_idx").on(t.userId)],
).enableRLS();

export const chatRooms = pgTable(
  "chat_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminTest: boolean("admin_test").notNull().default(false),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    /** 광고를 통해 시작한 방만, 일반 방은 null */
    adScene: text("ad_scene"),
    /** 이관 때 복사한 비회원 답변 수. 기존 방·로그인 직행·분기는 null */
    guestTurns: integer("guest_turns"),
    /** 회원이 고른 다음 행동 코드. 다음 방문에 이 방을 우선 표시 */
    resumeHint: text("resume_hint"),
    /** characters.scenarios 의 인덱스 */
    scenarioIndex: integer("scenario_index").notNull().default(0),
    personaId: uuid("persona_id").references(() => personas.id, { onDelete: "set null" }),
    /** 방 전용 메모 (유저노트 라이브러리 이전부터 쓰던 값). userNoteId가 있으면 그쪽이 우선 */
    userNote: text("user_note").notNull().default(""),
    /** 이 방에 적용한 유저노트 (user_notes) */
    userNoteId: uuid("user_note_id").references((): AnyPgColumn => userNotes.id, { onDelete: "set null" }),
    /** 메모리북: 대화를 자동 요약한 장기 기억 (사용자가 고칠 수 있다) */
    memoryBook: text("memory_book").notNull().default(""),
    memoryBookAuto: boolean("memory_book_auto").notNull().default(true),
    /** 메모리북에 반영된 마지막 메시지 시각 */
    memoryBookUntil: timestamp("memory_book_until", { withTimezone: true, precision: 3 }),
    /** 세부기억: 과거 대화 요약 조각을 관련도 순으로 불러온다 */
    detailedMemory: boolean("detailed_memory").notNull().default(false),
    /** 세부기억으로 한 번에 불러올 조각 수 */
    memoryChunks: integer("memory_chunks").notNull().default(5),
    /** 소설 모드: 지문 중심의 서술형 응답 */
    storyMode: boolean("story_mode").notNull().default(false),
    /** 채팅방 표시 설정: 말풍선 색, 멀티 이미지(false면 답변 본문 이미지를 첫 장만, 없으면 켬) */
    style: jsonb("style").$type<{ bubble?: string; multiImage?: boolean; statusTop?: boolean; voice?: "default" | "a" | "b" }>().notNull().default({}),
    /** 유저 사칭 모드: AI가 사용자 쪽 행동·대사도 함께 서술한다 */
    impersonation: boolean("impersonation").notNull().default(false),
    /** 채팅 이미지(감정·장면 이미지) 표시 */
    imagesEnabled: boolean("images_enabled").notNull().default(true),
    /** 답변마다 장면 이미지 자동 생성 */
    autoImage: boolean("auto_image").notNull().default(false),
    /**
     * 성인 장면 모드의 본문 장면 이미지: 대화 모델이 답변 중 이미지 자리(<image scene/>)를 고르고 확인 없이 그린다.
     * 새 방은 꺼짐. 테스트 기간에 만든 방은 마이그레이션(0006)에서 켜진 채로 둔다.
     */
    inlineImages: boolean("inline_images").notNull().default(false),
    /** 로어북 적용 개수 (기본 LOREBOOK_DEFAULT_LIMIT) */
    lorebookLimit: integer("lorebook_limit").notNull().default(5),
    /** 이 방에서 해금된 비공개 에셋 ID */
    unlockedImages: jsonb("unlocked_images").$type<string[]>().notNull().default([]),
    /** 분기로 만든 방이면 원본 방 */
    branchedFrom: uuid("branched_from"),
    modelId: text("model_id"),
    messageCount: integer("message_count").notNull().default(0),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    /** 마지막 방 이벤트 번호 (chat_room_events.seq). 이벤트를 쓸 때 이 행을 잠가 번호 순서대로 커밋되게 한다 */
    eventSeq: integer("event_seq").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index("chat_rooms_user_idx").on(t.userId, t.lastMessageAt),
    index("chat_rooms_character_idx").on(t.characterId),
  ],
).enableRLS();

/** 답변에 성공한 왕복만 기록한다. 가입 후에는 본문을 비우고 중복 복귀용 방 번호만 남긴다. */
export const guestChats = pgTable("guest_chats", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** 광고 체험은 쿠키 해시, 작품의 시작 장면으로 연 체험은 `쿠키 해시:작품 ID` (lib/guest/store.ts trialKey) */
  ownerHash: text("owner_hash").notNull().unique(),
  /** 기본값은 작품을 저장하지 않던 이전 코드가 만든 행(광고 작품)에만 쓰인다 */
  characterId: uuid("character_id").notNull().default("dab8d2e7-ce74-42bb-a83f-8f20672f5f6f"),
  /** 광고 도입 이름 또는 작품의 시작 설정 ID (lib/guest/scenes.ts) */
  scene: text("scene").notNull(),
  /** next는 그 답변 뒤에 고를 답장이다 (lib/guest/suggest.ts). 마지막 턴의 것만 화면에 보낸다 */
  turns: jsonb("turns").$type<{ text: string; answer: string; model: string; adult?: true; next?: string[] }[]>().notNull().default([]),
  pending: uuid("pending"),
  pendingUntil: timestamp("pending_until", { withTimezone: true }),
  roomId: uuid("room_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, t => [
  index("guest_chats_browser_idx").on(sql`split_part(${t.ownerHash}, ':', 1)`),
  index("guest_chats_expiry_idx").on(t.expiresAt),
]).enableRLS();

export type MessageMeta = {
  layouts?: ReplyLayouts;
  date?: string;
  location?: string;
  emotion?: string;
  /** 캐릭터가 사진을 보여 주는 장면일 때 사진 내용 ('사진 보기' 버튼으로 장면 이미지를 만든다) */
  photo?: string;
  /** 사용자 메시지에 쓴 제작자 단축어 (보낼 때 서버가 남긴다). 단축어 이름이 바뀌거나 지워져도 기록·칩이 남는다 */
  command?: { id: string; name: string };
  /**
   * 고정 상태창 값 (항목 ID → 값, 합쳐 300자 이내). 이 답변이 직접 쓴 값만 담는다(빠진 항목을 지어내지 않는다).
   * 답변을 만들 때의 기록이라 후보 전환·수정은 반영하지 않는다. 화면은 본문의 태그를 다시 읽는다(lib/status-window.ts).
   */
  state?: Record<string, string>;
  /** 이 답변의 장면에 있는 인물 카드 이름 (상태 태그 cast 값을 명단 이름으로 맞춘 것). 다음 턴에 그 인물의 카드를 이어서 불러온다 */
  cast?: string[];
  /** 이 답변을 만들 때 프롬프트에 넣은 인물 카드 이름 (lib/ai/cast.ts selectCast) */
  castLoaded?: string[];
};

export type MessageAttachment = { type: "image"; url: string; prompt: string; generationId: string };

export type MessageAudioFile = { url: string; hash: string; source?: string };

/** 합성 중 메시지나 방을 삭제해도 정산·장애 환불에 필요한 묶음 내역은 남긴다. */
export const speechReservations = pgTable(
  "speech_reservations",
  {
    token: uuid("token").primaryKey(),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    spent: jsonb("spent").$type<SpendResult>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("speech_reservations_expiry_idx").on(t.expiresAt)],
).enableRLS();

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
    /** 회원이 새로 보낸 메시지와 그 요청으로 완료한 첫 답변에만 true. 복사·재생성·이어쓰기는 새로 표시하지 않는다. */
    readerSubmit: boolean("reader_submit"),
    /** 재생성으로 만들어진 이전 답변들 (content 포함 전체 후보) */
    variants: jsonb("variants").$type<string[]>().notNull().default([]),
    meta: jsonb("meta").$type<MessageMeta>().notNull().default({}),
    /** 대화 중 생성한 장면 이미지 등 */
    attachments: jsonb("attachments").$type<MessageAttachment[]>().notNull().default([]),
    /** 이 답변을 만들 때 불러온 세부기억 조각 ID */
    appliedMemoryIds: jsonb("applied_memory_ids").$type<string[]>().notNull().default([]),
    /** 직전 음성은 기존 형식을 유지한다. 그 외 목소리·재생성 후보는 others에 둔다. */
    audio: jsonb("audio").$type<(MessageAudioFile & { others?: MessageAudioFile[] }) | null>(),
    /** 외부 합성 중 DB 연결을 점유하지 않는 기한부 단일 요청. 분기할 때 복사하지 않는다. */
    ttsJob: jsonb("tts_job").$type<{ token: string; until: number } | null>(),
    modelId: text("model_id"),
    cost: integer("cost").notNull().default(0),
    /** cost 중 유료 드립으로 결제된 몫 (제작자 수익 정산 기준) */
    paidCost: integer("paid_cost").notNull().default(0),
    /** 사용자가 내용을 직접 고친 시각 (신고 검토 때 원본이 아님을 표시) */
    editedAt: timestamp("edited_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_room_idx").on(t.roomId, t.createdAt),
    index("messages_created_idx").on(t.createdAt),
    // 저장소 정리가 음성 파일을 아직 쓰는 메시지를 찾는다(분기한 방은 원래 방의 음성 주소를 복사한다, lib/storage-cleanup.ts).
    index("messages_audio_url_idx")
      .on(sql`(${t.audio}->>'url')`)
      .where(sql`${t.audio} is not null`),
  ],
).enableRLS();

/**
 * 답변 생성 작업. 생성 중인 본문을 주기적으로 저장해 새로고침·다른 기기에서도 이어 보고(`GET /api/chat/[roomId]/stream`),
 * 사용자가 누른 중단을 생성 중인 서버에 전한다. 방마다 생성 중인 작업은 하나뿐이다 (같은 방 동시 요청·중복 차감 방지).
 */
export const chatGenerations = pgTable(
  "chat_generations",
  {
    /** 클라이언트가 만든 생성 ID (중단·이어보기에 쓴다) */
    id: text("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    /** 답변 메시지 ID (재생성이면 기존 답변) */
    messageId: text("message_id").notNull(),
    /** submit | continue | regenerate */
    kind: text("kind").notNull(),
    /** streaming | done | stopped | failed | cancelled(시작 전에 중단) */
    status: text("status").notNull().default("streaming"),
    /** 끊긴 스트림을 이어 받을 때도 이번 생성의 출력 양식을 유지한다. */
    layout: jsonb("layout").$type<ReplyLayout>(),
    /** 지금까지 만든 본문 (생성 중에는 주기적으로, 끝나면 최종본) */
    text: text("text").notNull().default(""),
    /** 사용자가 중단을 눌렀다. 생성 중인 서버가 다음 저장 때 확인하고 멈춘다 */
    stopRequested: boolean("stop_requested").notNull().default(false),
    /** 입력창 이미지 토글로 보낸 요청 (답변 뒤 장면 이미지를 만든다) */
    withImage: boolean("with_image").notNull().default(false),
    /** 답변 뒤 장면 이미지를 이미 한 화면이 요청했다 (여러 화면이 같이 보고 있어도 한 번만 만든다) */
    imageClaimed: boolean("image_claimed").notNull().default(false),
    /** 서버가 만든 선차감 원장 ID. 무료·구버전 생성은 비어 있다. */
    chargeId: uuid("charge_id"),
    /** 차감한 드립을 돌려줬다 */
    refunded: boolean("refunded").notNull().default(false),
    finishedAt: timestamp("finished_at", { withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("chat_generations_charge_idx").on(t.chargeId).where(sql`${t.chargeId} is not null`),
    uniqueIndex("chat_generations_streaming_idx").on(t.roomId).where(sql`${t.status} = 'streaming'`),
    index("chat_generations_room_idx").on(t.roomId, t.createdAt),
  ],
).enableRLS();

/**
 * 방 이벤트 로그. 이미 열려 있는 다른 탭·기기 화면이 `GET /api/chat/[roomId]/events`(SSE)로 받아
 * 새로고침 없이 맞춘다 (생성 시작·끝, 메시지 수정·삭제, 후보 전환, 장면 이미지). seq는 방마다 1부터 이어진다.
 * 메시지 내용은 담지 않고 가리키기만 한다 (받는 쪽이 그 메시지의 지금 상태를 읽는다).
 */
export const chatRoomEvents = pgTable(
  "chat_room_events",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    /** RoomEvent["type"] (lib/chat/room-event-types.ts) */
    type: text("type").notNull(),
    /** 종류별 내용 (메시지·생성 ID 등) */
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.seq] })],
).enableRLS();

/** 세부기억 조각: 오래된 대화 구간의 요약 */
export const roomMemories = pgTable(
  "room_memories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    /** 요약한 구간의 시작·끝 메시지 시각 */
    startAt: timestamp("start_at", { withTimezone: true, precision: 3 }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true, precision: 3 }).notNull(),
    /** Venice 임베딩 (없으면 키워드 매칭으로 대체) */
    embedding: jsonb("embedding").$type<number[] | null>(),
    ...timestamps,
  },
  // 같은 구간을 두 번 요약하지 않도록 (응답 후 갱신과 백필이 겹칠 때)
  (t) => [uniqueIndex("room_memories_segment_idx").on(t.roomId, t.endAt)],
).enableRLS();

/** 유저노트 라이브러리: 여러 방에서 골라 쓰는 사용자 메모 */
export const userNotes = pgTable(
  "user_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 이 캐릭터 전용 노트 (없으면 모든 캐릭터에서 사용) */
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    content: text("content").notNull(),
    /** 4,000자 확장 (메시지 1회 값에 고정가가 붙는다) */
    extended: boolean("extended").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("user_notes_user_idx").on(t.userId)],
).enableRLS();

/** 답변 평가 (좋아요/아쉬워요 + 사유). 모델 품질 지표로 쓴다 */
export const messageFeedback = pgTable(
  "message_feedback",
  {
    messageId: text("message_id")
      .primaryKey()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** like | dislike */
    rating: text("rating").notNull(),
    reason: text("reason").notNull().default(""),
    detail: text("detail").notNull().default(""),
    modelId: text("model_id"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("message_feedback_model_idx").on(t.modelId, t.createdAt)],
).enableRLS();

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
  /** 모델 선택 화면 표시용: '' | new | hot | best | sale */
  badge: text("badge").notNull().default(""),
  /** 할인 전 차감액 (badge=sale일 때 취소선으로 표시) */
  listCost: integer("list_cost"),
  /**
   * 아른 클럽 선공개(정책안 v2.8): earlyUntil 전까지는 이 등급 이상만 목록에서 보고 쓴다(백작 = 신규 모델 선체험, 후작 = 독점 선공개).
   * 비어 있으면 모두에게 공개된 모델이다.
   */
  earlyTier: text("early_tier").notNull().default(""),
  earlyUntil: timestamp("early_until", { withTimezone: true, precision: 3 }),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}).enableRLS();

/** Venice 이미지 모델 카탈로그 */
export const imageModels = pgTable("image_models", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** 이미지 1장당 차감 드립 */
  cost: integer("cost").notNull().default(10),
  enabled: boolean("enabled").notNull().default(true),
  isDefault: boolean("is_default").notNull().default(false),
  /** aspect: aspect_ratio, pixel: width/height */
  sizing: text("sizing").notNull().default("aspect"),
  aspectRatios: jsonb("aspect_ratios").$type<string[]>().notNull().default(["1:1", "3:4", "9:16"]),
  /** 성인 인증 사용자의 성인 이미지 생성 허용 */
  allowsAdult: boolean("allows_adult").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}).enableRLS();

// ── AI 원가 ─────────────────────────────────────────────────────────────

type VeniceUsd = { usd?: number; diem?: number };
type VeniceTokenRates = { input?: VeniceUsd; cache_input?: VeniceUsd; cache_write?: VeniceUsd; output?: VeniceUsd };

/** Venice /models 의 model_spec.pricing 원본 (텍스트·임베딩은 100만 토큰당, TTS는 100만 자당, 이미지는 장당 USD) */
export type VenicePricing = VeniceTokenRates & {
  /** 입력이 context_token_threshold를 넘으면 쓰는 단가 */
  extended?: VeniceTokenRates & { context_token_threshold?: number };
  /** 이미지: 해상도 구분 없는 장당 가격 */
  generation?: VeniceUsd;
  /** 이미지 편집: 기본 장당 가격 */
  inpaint?: VeniceUsd;
  /** 이미지·편집: 해상도별 장당 가격 (1K, 2K, 4K) */
  resolutions?: Record<string, VeniceUsd>;
  /** 이미지·편집: 해상도·품질별 장당 가격. quality를 보내지 않으면 기본 품질(high)로 청구된다 */
  quality?: Record<string, Record<string, VeniceUsd>>;
  /** 이미지 편집: 입력 이미지 추가 요금 (included장까지 무료) */
  inputImages?: { included?: number; additional?: VeniceUsd };
};

/** Venice 모델 단가 (lib/ai/venice-pricing.ts가 동기화한다. 요청 경로에서는 Venice를 부르지 않고 이 표를 쓴다) */
export const venicePrices = pgTable("venice_prices", {
  modelId: text("model_id").primaryKey(),
  /** Venice 모델 유형: text | embedding | image | inpaint | tts | upscale */
  type: text("type").notNull(),
  pricing: jsonb("pricing").$type<VenicePricing>().notNull(),
  ...timestamps,
}).enableRLS();

/**
 * Venice 호출 1회의 원가 기록 (lib/ai/usage.ts). 드립 차감액과 실제 원가를 맞춰 보는 데 쓴다.
 * 대상(방·캐릭터·메시지)이 지워져도 원가 기록은 남아야 하므로 외래 키를 두지 않는다.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id"),
    adminTest: boolean("admin_test").notNull().default(false),
    roomId: uuid("room_id"),
    characterId: uuid("character_id"),
    messageId: text("message_id"),
    /** lib/ai/usage.ts UsageKind */
    kind: text("kind").notNull(),
    modelId: text("model_id").notNull(),
    /** 입력 토큰 전체 (캐시 읽기·쓰기 토큰 포함) */
    promptTokens: integer("prompt_tokens").notNull().default(0),
    cachedReadTokens: integer("cached_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    /** 출력 토큰 (추론 토큰 포함) */
    completionTokens: integer("completion_tokens").notNull().default(0),
    /** 이미지 장수, TTS 글자 수 */
    units: integer("units").notNull().default(0),
    /** 원가(USD). 단가가 없어 계산하지 못했으면 null (단가 동기화 때 채운다) */
    usdCost: numeric("usd_cost", { precision: 14, scale: 8, mode: "number" }),
    /** venice: 응답에 적힌 청구액 | price: 단가로 계산 | unbilled: 청구되지 않은 실패 */
    costSource: text("cost_source"),
    /** 이 호출로 사용자에게 차감한 드립 (환불했으면 0) */
    chargedDrips: integer("charged_drips").notNull().default(0),
    /** chargedDrips 중 유료 드립 몫 */
    paidDrips: integer("paid_drips").notNull().default(0),
    /** Venice가 쓸 수 있는 결과를 돌려줬는지 */
    ok: boolean("ok").notNull().default(true),
    /** 실패 사유·특이사항 (censored, blurred, HTTP 상태 등) */
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_usage_created_idx").on(t.createdAt),
    index("ai_usage_model_idx").on(t.modelId, t.createdAt),
    index("ai_usage_user_idx").on(t.userId, t.createdAt),
  ],
).enableRLS();

export const pointTransactions = pgTable(
  "point_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 양수: 적립, 음수: 사용 */
    amount: integer("amount").notNull(),
    /** amount 중 보너스(이벤트) 드립 몫 */
    bonusAmount: integer("bonus_amount").notNull().default(0),
    balanceAfter: integer("balance_after").notNull(),
    /** lib/points.ts PointTxType */
    type: text("type").notNull(),
    description: text("description").notNull().default(""),
    /** 캐릭터 대화에 쓰거나 돌려받은 드립이면 그 캐릭터 (제작자 수익 정산 기준) */
    characterId: uuid("character_id").references((): AnyPgColumn => characters.id, { onDelete: "set null" }),
    /** 대화 선차감 원장의 ID와 거래 시각. 연결된 추가 차감·환불에도 기록하고 createdAt은 각 거래 시각으로 둔다. */
    chatChargeId: uuid("chat_charge_id"),
    chatChargedAt: timestamp("chat_charged_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    index("point_tx_user_idx").on(t.userId, t.createdAt),
    index("point_tx_character_idx").on(t.characterId, t.createdAt),
    // 선차감 하나에 기본 차감·추가 차감·사용 취소는 각각 한 번만 허용한다.
    uniqueIndex("point_tx_chat_charge_idx").on(t.chatChargeId, t.type).where(sql`${t.chatChargeId} is not null`),
  ],
).enableRLS();

/** 방이나 생성 기록을 지워도 미확정 차감은 남긴다. 저장·환불 시 원자적으로 제거한다. */
export const chatChargeReservations = pgTable("chat_charge_reservations", {
  transactionId: uuid("transaction_id").primaryKey().references(() => pointTransactions.id, { onDelete: "cascade" }),
  spent: jsonb("spent").$type<SpendResult>().notNull(),
}).enableRLS();

/** 고객용 거래 명세의 정정. 잔액이 null이면 상계한 두 거래를 숨기고, 그 사이 거래에는 정정된 표시 잔액을 쓴다. */
export const pointHistoryCorrections = pgTable("point_history_corrections", {
  transactionId: uuid("transaction_id").primaryKey().references(() => pointTransactions.id, { onDelete: "cascade" }),
  displayBalanceAfter: integer("display_balance_after"),
}).enableRLS();

/** 선정 주소는 해시로 대조한다. 탈퇴해도 지급 시각은 남아 같은 주소의 재가입으로 다시 받을 수 없다. */
export const betaCreatorRecipients = pgTable("beta_creator_recipients", {
  emailHash: text("email_hash").primaryKey(),
  grantedUserId: text("granted_user_id").unique().references(() => user.id, { onDelete: "set null" }),
  grantedAt: timestamp("granted_at", { withTimezone: true, precision: 3 }),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/** 정정 전 선정 주소. 원본 신청서를 다시 등록해도 한 신청이 두 건으로 늘어나지 않는다. */
export const betaCreatorEmailCorrections = pgTable("beta_creator_email_corrections", {
  previousHash: text("previous_hash").primaryKey(),
  correctedHash: text("corrected_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/**
 * 드립 묶음. paid(충전)는 만료가 없고, bonus(출석·이벤트·쿠폰)는 만료될 수 있다.
 * user.points = 만료되지 않은 묶음의 remaining 합계 (lib/points.ts가 함께 갱신한다).
 */
export const pointLots = pgTable(
  "point_lots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** paid | bonus | dev (lib/points.ts LotKind) */
    kind: text("kind").notNull(),
    amount: integer("amount").notNull(),
    remaining: integer("remaining").notNull(),
    source: text("source").notNull().default(""),
    orderId: text("order_id").references((): AnyPgColumn => orders.id, { onDelete: "set null" }),
    /** 이 결제로 준 보상(친구 초대·충전 2배 선물)의 주문. 그 주문을 전액 환불하면 남은 만큼 회수한다. order_id와 달리 그 주문의 환불 묶음에는 넣지 않는다 */
    rewardOrderId: text("reward_order_id").references((): AnyPgColumn => orders.id, { onDelete: "set null" }),
    /** 웹·신규 Play 유료분은 충전일부터 1년씩 연장한다. Apple·기존 스토어 유료분과 만료 없는 보너스는 null이다. */
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }),
    /** 유효기간이 지나 쓸 수 없게 된 유료 크라운(만료분). 충전한 날부터 5년 안에는 환불 대상이라 지우지 않고 여기로 옮겨 둔다 */
    expiredRemaining: integer("expired_remaining").notNull().default(0),
    /** 유료 크라운 유효기간이 끝나기 30일 전 안내를 보낸 때(한 번만 보낸다). 유효기간을 늘리면 비운다 */
    expiryNotifiedAt: timestamp("expiry_notified_at", { withTimezone: true, precision: 3 }),
    /** 환불 신청 기간(충전한 날부터 5년)이 끝나 만료분이 소멸한 때. expired_remaining에는 소멸한 수량이 그대로 남는다 */
    lapsedAt: timestamp("lapsed_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("point_lots_user_idx").on(t.userId, t.remaining), index("point_lots_expiry_idx").on(t.expiresAt), index("point_lots_order_idx").on(t.orderId).where(sql`order_id is not null`),
    index("point_lots_reward_order_idx").on(t.rewardOrderId).where(sql`reward_order_id is not null`),
    index("point_lots_expired_idx").on(t.userId).where(sql`expired_remaining > 0`),
  ],
).enableRLS();

export const checkIns = pgTable(
  "check_ins",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** KST 기준 YYYY-MM-DD */
    day: text("day").notNull(),
    /** 지급한 크라운 (누적 출석 보너스 포함) */
    reward: integer("reward").notNull().default(0),
    /** 출석 플러스 보너스 지급 여부 */
    plus: boolean("plus").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
).enableRLS();

/**
 * 출석한 날 저가 모델로 받는 무료 답변(lib/free-replies.ts). 답변 하나가 한 줄이고, 실패하거나 짧게 끊긴 답변은 줄을 지워 횟수를 돌려준다.
 * 생성 기록은 방을 지우면 함께 사라지므로 외래 키로 묶지 않는다(방을 지워도 쓴 횟수는 남는다).
 */
export const freeReplyUses = pgTable(
  "free_reply_uses",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    generationId: text("generation_id").notNull(),
    /** 횟수를 센 날 (KST YYYY-MM-DD) */
    day: text("day").notNull(),
    modelId: text("model_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.generationId] }), index("free_reply_uses_day_idx").on(t.userId, t.day)],
).enableRLS();

/** 룰렛: KST 하루 1회 */
export const spins = pgTable(
  "spins",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    reward: integer("reward").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
).enableRLS();

export const coupons = pgTable("coupons", {
  /** 대문자 쿠폰 코드 */
  code: text("code").primaryKey(),
  title: text("title").notNull(),
  /**
   * grant: 등록하면 reward만큼 보너스를 바로 준다.
   * charge_double: 받아 두기만 하고, 기간 안에 쓰기로 고른 충전 한 번에 기본 크라운만큼(maxBonus까지) 보너스를 더 준다(lib/coupon-gifts.ts).
   */
  kind: text("kind").notNull().default("grant"),
  /** grant: 주는 보너스. charge_double: 쓰지 않는다(0) */
  reward: integer("reward").notNull(),
  /** charge_double: 한 번에 더 주는 보너스 상한 */
  maxBonus: integer("max_bonus"),
  /** 보너스 크라운 유효기간(일). 비우면 일반 지급은 만료 없음, 충전 2배는 30일 */
  bonusExpiresDays: integer("bonus_expires_days"),
  maxRedemptions: integer("max_redemptions"),
  redeemedCount: integer("redeemed_count").notNull().default(0),
  startsAt: timestamp("starts_at", { withTimezone: true, precision: 3 }),
  endsAt: timestamp("ends_at", { withTimezone: true, precision: 3 }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    code: text("code")
      .notNull()
      .references(() => coupons.code, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    /** charge_double: 선물을 붙인 충전. 비어 있으면 등록만 하고 아직 쓰지 않았다 */
    usedAt: timestamp("used_at", { withTimezone: true, precision: 3 }),
    orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
    /** charge_double: 더 준 보너스 */
    bonus: integer("bonus").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.code, t.userId] }), index("coupon_redemptions_user_idx").on(t.userId, t.usedAt)],
).enableRLS();

/**
 * 추천인: 가입자(referee)마다 추천인은 한 명.
 * 보상은 코드를 등록할 때가 아니라 가입자의 첫 실결제 때 양쪽에 준다(2026-11 정책안 v2.8, lib/referrals.ts). rewardedAt이 있으면 지급을 마쳤다.
 */
export const referrals = pgTable(
  "referrals",
  {
    refereeId: text("referee_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    referrerId: text("referrer_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    /** 가입자가 첫 실결제를 해 보상을 준 시각. 2026-11 전 등록분은 그때 바로 받았으므로 created_at으로 채운다(마이그레이션) */
    rewardedAt: timestamp("rewarded_at", { withTimezone: true, precision: 3 }),
    /** 팬 유입 보상(정책안 v2.8 3.4) 기간 끝. 추천인이 제작자면 첫 실결제 때 6개월 뒤로 정하고, 그때까지 결제액의 5%를 플로린으로 준다 */
    fanUntil: timestamp("fan_until", { withTimezone: true, precision: 3 }),
  },
  (t) => [index("referrals_referrer_idx").on(t.referrerId)],
).enableRLS();

/** 결제 주문 (충전·패스). provider: firstpay | firstpay_test | toss | toss_test | mock */
export const orders = pgTable(
  "orders",
  {
    /** 결제사에 넘기는 주문번호 (ord_xxx) */
    id: text("id").primaryKey(),
    /** 탈퇴해도 거래 기록은 법정 보관 기간 동안 남긴다 (사용자 연결만 끊는다) */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** 대화방에서 시작한 단건 주문. 방 삭제 시 거래는 남기고 연결만 해제 */
    roomId: uuid("room_id").references(() => chatRooms.id, { onDelete: "set null" }),
    /** charge | pass */
    kind: text("kind").notNull(),
    productId: text("product_id").notNull(),
    orderName: text("order_name").notNull(),
    /** 결제 금액(원) */
    amount: integer("amount").notNull(),
    refundedAmount: integer("refunded_amount").notNull().default(0),
    /** pending | paid | failed | canceled */
    status: text("status").notNull().default("pending"),
    provider: text("provider").notNull(),
    paymentKey: text("payment_key"),
    method: text("method"),
    failReason: text("fail_reason"),
    /** 자동 충전으로 만들어진 주문 */
    auto: boolean("auto").notNull().default(false),
    /** 이 주문에 붙여 준 충전 보너스 드립(상품 보너스 + 충전 스텝업). 결제 1건 보너스 합산 상한(25%) 계산에 쓴다 */
    bonusAmount: integer("bonus_amount").notNull().default(0),
    /**
     * 이 충전에 쓰기로 고른 2배 혜택(lib/coupon-gifts.ts): 쿠폰 코드 | first-charge(첫 충전 혜택) | none(쓰지 않음, 쿠폰을 아껴 둠).
     * 비어 있으면 선택을 기록하지 않던 코드가 만든 주문이라, 받아 둔 쿠폰을 그때 방식대로 붙인다. 이용권·앱 주문은 쓰지 않는다.
     */
    chargeGift: text("charge_gift"),
    paidAt: timestamp("paid_at", { withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [
    index("orders_user_idx").on(t.userId, t.createdAt),
    index("orders_room_idx").on(t.roomId).where(sql`${t.roomId} is not null`),
  ],
).enableRLS();

/** 결제사 호출 전에 회수할 재화를 확보한다. 같은 주문에 처리 중인 환불은 하나만 허용한다. */
export const orderRefunds = pgTable(
  "order_refunds",
  {
    id: uuid("id").primaryKey(),
    orderId: text("order_id").notNull().references(() => orders.id),
    adminId: text("admin_id").references(() => user.id, { onDelete: "set null" }),
    reason: text("reason").notNull(),
    /** expired: 유효기간이 지난 유료 크라운(만료분) 환불. 환불 대상 금액의 90%를 돌려준다 */
    mode: text("mode").notNull().$type<"withdrawal" | "service_error" | "expired">(),
    status: text("status").notNull().$type<"pending" | "completed" | "failed">(),
    previousAmount: integer("previous_amount").notNull(),
    amount: integer("amount").notNull(),
    fee: integer("fee").notNull(),
    // late: 환불 결과를 기다리는 동안 실패한 답변에서 돌아와 이 요청에 묶어 둔 몫(보류 해제 때 함께 돌려준다)
    // expired: 묶음의 남은 수량이 아니라 만료분(expired_remaining)에서 뺀 몫. 잔액에는 이미 없어서 지갑 합계를 건드리지 않는다
    lots: jsonb("lots").notNull().$type<{ id: string; kind: string; take: number; late?: boolean; expired?: boolean }[]>(),
    passId: uuid("pass_id"),
    result: text("result"),
    ...timestamps,
  },
  (t) => [
    index("order_refunds_history_idx").on(t.orderId, t.createdAt),
    uniqueIndex("order_refunds_pending_idx").on(t.orderId).where(sql`status = 'pending'`),
  ],
).enableRLS();

export type OrderRefund = typeof orderRefunds.$inferSelect;

/**
 * 회원이 상점 결제 내역에서 낸 환불 신청. 신청만 기록하고 재화는 묶지 않는다.
 * 실제 카드 취소는 관리자가 환불 관리에서 처리할 때(order_refunds) 실행하고, 그때 이 신청을 완료로 닫는다(lib/refund-requests.ts).
 */
export const refundRequests = pgTable(
  "refund_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: text("order_id").notNull().references(() => orders.id),
    /** 탈퇴해도 신청 기록은 남긴다 (사용자 연결만 끊는다) */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** requested 접수 | completed 환불 완료 | rejected 반려 | canceled 회원이 취소 */
    status: text("status").notNull().default("requested").$type<"requested" | "completed" | "rejected" | "canceled">(),
    /** 환불을 신청한 충전 크라운 수 (이용권은 0) */
    crowns: integer("crowns").notNull(),
    /** 회원이 적은 사유 (선택) */
    reason: text("reason").notNull().default(""),
    /** 신청할 때 보여 준 예상 환불 금액·수수료·회수할 충전 보너스. 확정 금액은 처리할 때 남은 크라운으로 다시 계산한다 */
    quotedAmount: integer("quoted_amount").notNull(),
    quotedFee: integer("quoted_fee").notNull(),
    quotedBonus: integer("quoted_bonus").notNull(),
    /** 반려할 때 회원에게 보여 주는 답변 */
    reply: text("reply").notNull().default(""),
    handledBy: text("handled_by").references(() => user.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true, precision: 3 }),
    /** 이 신청을 처리한 환불(order_refunds.id) */
    refundId: uuid("refund_id"),
    ...timestamps,
  },
  (t) => [
    index("refund_requests_order_idx").on(t.orderId, t.createdAt),
    index("refund_requests_user_idx").on(t.userId, t.createdAt),
    // 처리 대기 목록(관리자)과 '주문마다 열린 신청은 하나'
    index("refund_requests_open_list_idx").on(t.createdAt).where(sql`status = 'requested'`),
    uniqueIndex("refund_requests_open_idx").on(t.orderId).where(sql`status = 'requested'`),
  ],
).enableRLS();

export type RefundRequest = typeof refundRequests.$inferSelect;

/** 보유 패스 (무제한 이용권·출석 플러스·메모리+) */
export const userPasses = pgTable(
  "user_passes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** lib/passes.ts PASS_PRODUCTS의 id */
    productId: text("product_id").notNull(),
    /** unlimited | checkin_plus | memory_plus */
    kind: text("kind").notNull(),
    orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
    startsAt: timestamp("starts_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
    refundHeld: boolean("refund_held").notNull().default(false),
    canceledAt: timestamp("canceled_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("user_passes_user_idx").on(t.userId, t.expiresAt)],
).enableRLS();

/**
 * 자동 충전 카드(정기결제 빌키). 카드번호는 결제사만 갖고, 여기에는 결제사가 발급한 빌키와 화면 표시용 정보만 둔다.
 * 등록 시도마다 새 회원번호(custNo)로 pending 행을 만들고, 결제사가 돌려준 결과(returnUrl)를 그 번호로 찾아 active로 바꾼다.
 * 삭제·교체·탈퇴한 카드는 removed로 두었다가 결제사에서 빌키를 지운 뒤 행을 지운다(lib/billing-cards.ts purgeRemovedBillingCards).
 */
export const billingCards = pgTable(
  "billing_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 탈퇴하면 연결만 끊는다. 결제사에서 빌키를 지울 때까지 행이 남는다 */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    /** firstpay */
    provider: text("provider").notNull(),
    /** 빌키를 발급한 가맹점 ID. 지금 설정과 다르면(개발계 → 운영계 전환) 쓰지 않는다 */
    mxId: text("mx_id").notNull(),
    /** 결제사에 넘긴 회원번호 (등록 시도마다 새로 만든다) */
    custNo: text("cust_no").notNull().unique(),
    /** pending | active | removed */
    status: text("status").notNull().default("pending"),
    billKey: text("bill_key"),
    /** 카드사 이름 (현대카드 등) */
    issuer: text("issuer"),
    /** 가린 카드번호 (앞자리만 보인다) */
    cardNo: text("card_no"),
    checkCard: boolean("check_card").notNull().default(false),
    /** 자동결제(정기결제) 동의 일시: 등록 창으로 보내기 전에 받는다 */
    agreedAt: timestamp("agreed_at", { withTimezone: true, precision: 3 }).notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [
    index("billing_cards_user_idx").on(t.userId),
    uniqueIndex("billing_cards_active_idx").on(t.userId).where(sql`${t.status} = 'active'`),
  ],
).enableRLS();

/** 자동 충전 설정: 잔액이 threshold 아래로 내려가면 productId를 충전한다 */
export const autoRecharges = pgTable("auto_recharges", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  threshold: integer("threshold").notNull().default(50),
  productId: text("product_id").notNull(),
  lastChargedAt: timestamp("last_charged_at", { withTimezone: true, precision: 3 }),
  failCount: integer("fail_count").notNull().default(0),
  ...timestamps,
}).enableRLS();

// ── 제작자 수익 ─────────────────────────────────────────────────────

/** 스타(제작자 수익) 거래 내역 */
export const starTransactions = pgTable(
  "star_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    /** chat | donation | exchange | payout | refund | admin */
    type: text("type").notNull(),
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "set null" }),
    /** 결제로 준 팬 유입 보상(type fan)이면 그 주문. 그 주문을 환불하면 환불 비율만큼 같은 type의 음수로 회수한다 */
    orderId: text("order_id").references(() => orders.id, { onDelete: "set null" }),
    description: text("description").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("star_tx_user_idx").on(t.userId, t.createdAt), index("star_tx_order_idx").on(t.orderId).where(sql`order_id is not null`)],
).enableRLS();

/** 일별·캐릭터별 대화 수익 정산 결과 (cron이 전날분을 집계) */
export const creatorEarnings = pgTable(
  "creator_earnings",
  {
    /** KST YYYY-MM-DD */
    day: text("day").notNull(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    /** 탈퇴로 계정이 지워지면 null (정산 기록은 국세기본법에 따라 5년 남긴다) */
    creatorId: text("creator_id").references(() => user.id, { onDelete: "set null" }),
    /** 그날 이 캐릭터 대화에 쓰인 유료 드립 */
    paidSpent: integer("paid_spent").notNull(),
    /** 정산에서 뺀 보너스·개발용 드립 사용분 (정산 명세서의 제외분, 본인 대화는 따로 세지 않는다) */
    bonusSpent: integer("bonus_spent").notNull().default(0),
    /** 적용한 배분율(만분율, 1505 = 15.05%). 2026-11 전 기록은 0 */
    rateBp: integer("rate_bp").notNull().default(0),
    /** 사용자 메시지 수 */
    chats: integer("chats").notNull().default(0),
    stars: integer("stars").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.day, t.characterId] }), index("creator_earnings_creator_idx").on(t.creatorId, t.day)],
).enableRLS();

/**
 * 첫 공개 지원금(정책안 v2.8 제작자 혜택 5.1·5.2, lib/creator-grants.ts) 지급 기록. 캐릭터마다 종류별로 한 번만 준다.
 * kind: first(공개 14일 안 조건 달성) | perf_1(60일 유료 사용 50만) | perf_2(150만). stars는 그 단계에 실제로 준 스타.
 */
export const creatorGrants = pgTable(
  "creator_grants",
  {
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    stars: integer("stars").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.kind] }), index("creator_grants_created_idx").on(t.createdAt)],
).enableRLS();

/**
 * 아른 클럽·이벤트 보상 지급 기록(lib/club.ts). key마다 한 번만 준다:
 * promotion:<등급>(승급 축하) · payback:<YYYY-MM>(월간 페이백, 지난달 결제분) · birthday:<YYYY> · welcome:<YYYY-MM-DD>(웰컴백 시작일).
 */
export const clubRewards = pgTable(
  "club_rewards",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    amount: integer("amount").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
).enableRLS();

/** 후원: 사용자가 드립으로 제작자를 응원한다 */
export const donations = pgTable(
  "donations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fromUserId: text("from_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    toUserId: text("to_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "set null" }),
    amount: integer("amount").notNull(),
    stars: integer("stars").notNull(),
    message: text("message").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("donations_to_idx").on(t.toUserId, t.createdAt), index("donations_from_idx").on(t.fromUserId, t.createdAt)],
).enableRLS();

/** 스타 정산(현금화) 신청. 운영자가 확인 후 처리한다 */
export const payoutRequests = pgTable(
  "payout_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** 탈퇴로 계정이 지워지면 null (지급·원천징수 기록은 국세기본법에 따라 5년 남긴다) */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    stars: integer("stars").notNull(),
    /** 사업소득 원천징수(소득세 3% + 지방소득세 0.3%, 소액부징수 반영, lib/payouts.ts). 2026-11 전 신청은 0 */
    withholding: integer("withholding").notNull().default(0),
    /** 실지급액(원 환산액 - withholding, 원 환산액 = 플로린 × STAR_WON: 2026-11-05 0.8원, 2026-11-06부터 1원). 2026-11 전 신청은 0(그때는 1플로린 = 1원) */
    net: integer("net").notNull().default(0),
    /** requested | paid | rejected */
    status: text("status").notNull().default("requested"),
    note: text("note").notNull().default(""),
    adminNote: text("admin_note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [index("payout_requests_status_idx").on(t.status, t.createdAt)],
).enableRLS();

export const userBadges = pgTable(
  "user_badges",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** lib/badges.ts BADGES의 id */
    badgeId: text("badge_id").notNull(),
    earnedAt: timestamp("earned_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.badgeId] })],
).enableRLS();

// ── 이미지 생성 ─────────────────────────────────────────────────────────

export const imageGenerations = pgTable(
  "image_generations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "set null" }),
    roomId: uuid("room_id").references(() => chatRooms.id, { onDelete: "set null" }),
    prompt: text("prompt").notNull(),
    negativePrompt: text("negative_prompt").notNull().default(""),
    modelId: text("model_id").notNull(),
    aspectRatio: text("aspect_ratio").notNull().default("1:1"),
    /** 한 번에 여러 장을 만들 때 같은 묶음 ID */
    batchId: uuid("batch_id"),
    /** 대화 중 장면 이미지면 해당 메시지 */
    messageId: text("message_id"),
    style: text("style").notNull().default(""),
    url: text("url").notNull(),
    cost: integer("cost").notNull().default(0),
    /** 1~5 별점 */
    rating: integer("rating"),
    /** 아쉬워요 사유 코드 */
    feedback: text("feedback").notNull().default(""),
    isAdult: boolean("is_adult").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("image_gen_user_idx").on(t.userId, t.createdAt), index("image_gen_batch_idx").on(t.batchId)],
).enableRLS();

// ── 운영 ────────────────────────────────────────────────────────────────

export const banners = pgTable("banners", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull().default(""),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  imageUrl: text("image_url"),
  href: text("href").notNull().default("/"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  /** hero(홈 상단 캐러셀) | strip(띠 배너) | popup(홈 진입 팝업) */
  type: text("type").notNull().default("hero"),
  startsAt: timestamp("starts_at", { withTimezone: true, precision: 3 }),
  endsAt: timestamp("ends_at", { withTimezone: true, precision: 3 }),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/** 운영자가 구성하는 홈 섹션. kind별 조회 규칙은 lib/queries/home.ts */
export const homeSections = pgTable("home_sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  /** trending | rising | male_today | popular | new | official | exclusive | boost | bl | hl | category | tag (lib/queries/home.ts) */
  kind: text("kind").notNull(),
  /** category id 또는 tag 이름 */
  param: text("param").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** lib/moderation.ts REPORT_TARGETS */
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    /** 신고 유형 코드 (lib/moderation.ts REPORT_REASONS) */
    reason: text("reason").notNull(),
    detail: text("detail").notNull().default(""),
    /** open | resolved | dismissed */
    status: text("status").notNull().default("open"),
    adminNote: text("admin_note").notNull().default(""),
    handledBy: text("handled_by").references(() => user.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("reports_unique_idx").on(t.reporterId, t.targetType, t.targetId),
    index("reports_target_idx").on(t.targetType, t.targetId, t.status),
    index("reports_status_idx").on(t.status, t.createdAt),
  ],
).enableRLS();

export const feedbackThreads = pgTable(
  "feedback_threads",
  {
    id: uuid("id").primaryKey(),
    ownerId: text("owner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    category: text("category", { enum: ["idea", "bug", "creation", "other"] }).notNull(),
    title: text("title").notNull(),
    status: text("status", { enum: ["waiting", "answered"] }).notNull().default("waiting"),
    ...timestamps,
  },
  (t) => [
    index("feedback_threads_owner_idx").on(t.ownerId, t.updatedAt),
    index("feedback_threads_status_idx").on(t.status, t.updatedAt),
    index("feedback_threads_recent_idx").on(t.updatedAt),
  ],
).enableRLS();

export const feedbackMessages = pgTable(
  "feedback_messages",
  {
    id: serial("id").primaryKey(),
    threadId: uuid("thread_id").notNull().references(() => feedbackThreads.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    staff: boolean("staff").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("feedback_messages_request_idx").on(t.threadId, t.requestId)],
).enableRLS();

// 첨부 원본은 공개 미디어 저장소에 올리지 않는다. 대화와 한 트랜잭션에 저장하고 내려받을 때만 읽는다.
const bytea = customType<{ data: Uint8Array }>({ dataType: () => "bytea" });
export const feedbackAttachments = pgTable(
  "feedback_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: integer("message_id").notNull().references(() => feedbackMessages.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    bytes: bytea("bytes").notNull(),
  },
  (t) => [index("feedback_attachments_message_idx").on(t.messageId, t.position)],
).enableRLS();

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** lib/notifications.ts NOTIFICATION_TYPES */
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    href: text("href"),
    imageUrl: text("image_url"),
    readAt: timestamp("read_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
).enableRLS();

export const notices = pgTable(
  "notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** notice | event | update | policy */
    category: text("category").notNull().default("notice"),
    title: text("title").notNull(),
    /** 줄바꿈을 유지하는 일반 텍스트 */
    body: text("body").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    published: boolean("published").notNull().default(true),
    publishedAt: timestamp("published_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("notices_published_idx").on(t.published, t.publishedAt)],
).enableRLS();

/** 개발자 노트 변경 한 줄. kind: new 새 기능 · improve 개선 · fix 고침, requested: 이용자·제작자 의견에서 나온 변경 */
export type DevNoteItem = { kind: "new" | "improve" | "fix"; text: string; requested: boolean };

/** 개발자 노트(/dev-notes): 이용자에게 보여도 되는 변경만 적는다(쓰면 안 되는 내용은 lib/dev-notes/shared.ts). */
export const devNotes = pgTable(
  "dev_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    items: jsonb("items").$type<DevNoteItem[]>().notNull().default([]),
    published: boolean("published").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    /** 디스코드 '개발자-노트' 포럼에 올린 시각(lib/dev-notes/discord.ts). 처음 공개될 때 한 번만 올리고, 이 기능 전에 공개된 노트는 0026에서 채워 다시 올리지 않는다. */
    discordPostedAt: timestamp("discord_posted_at", { withTimezone: true, precision: 3 }),
    ...timestamps,
  },
  (t) => [index("dev_notes_published_idx").on(t.published, t.publishedAt)],
).enableRLS();

/**
 * 개발자 노트가 반영한 피드백. 노트를 지우면 연결만 지워지고 피드백은 남는다.
 * 노트가 보이는 상태로 저장될 때 아직 알리지 않은 연결의 작성자에게 '의견이 반영됐어요'를 한 번 보내고 notified_at을 찍는다.
 */
export const devNoteThreads = pgTable(
  "dev_note_threads",
  {
    noteId: uuid("note_id").notNull().references(() => devNotes.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").notNull().references(() => feedbackThreads.id, { onDelete: "cascade" }),
    notifiedAt: timestamp("notified_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [primaryKey({ columns: [t.noteId, t.threadId] }), index("dev_note_threads_thread_idx").on(t.threadId)],
).enableRLS();

/** 개발자 노트의 '지금 만들고 있어요' 목록. 날짜는 약속하지 않고 상태만 보여 준다. 반영하면 노트를 쓰고 이 항목은 내린다. */
export const devRoadmap = pgTable(
  "dev_roadmap",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status", { enum: ["reviewing", "planned", "building"] }).notNull().default("reviewing"),
    requested: boolean("requested").notNull().default(true),
    visible: boolean("visible").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("dev_roadmap_visible_idx").on(t.visible, t.sortOrder)],
).enableRLS();

/**
 * 휴대폰 본인확인 요청과 결과. 업체 결과 원문(이름·생년월일·휴대폰 번호·CI·DI)은 남기지 않는다.
 * 실패·만료 요청은 cron이 30일 뒤 지운다.
 */
export const identityVerifications = pgTable(
  "identity_verifications",
  {
    /** 업체에 넘기는 요청 번호(무작위) */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 본인확인 업체 (lib/identity/providers.ts) */
    provider: text("provider").notNull(),
    /** adult(처음 성인 인증) | reverify(1년 재확인) | creator(작품 제작·정산) */
    purpose: text("purpose").notNull(),
    /** requested | verified | minor | duplicate | mismatch | cancelled | failed | expired */
    status: text("status").notNull().default("requested"),
    /** 업체 거래 식별값(NICE transaction_id 등). 기록·문의용(결과 주소의 요청 번호로 요청을 찾는다) */
    providerTxId: text("provider_tx_id"),
    /** 업체 결과를 조회·복호화할 요청별 값(NICE: transaction_id·접근 토큰·ticket·iterators). 끝나면 지운다 */
    secret: text("secret"),
    /** 끝난 뒤 돌아갈 화면 */
    returnTo: text("return_to").notNull().default("/settings/safety"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    index("identity_verifications_user_idx").on(t.userId, t.createdAt),
    index("identity_verifications_status_idx").on(t.status, t.createdAt),
    uniqueIndex("identity_verifications_provider_tx_idx").on(t.provider, t.providerTxId),
  ],
).enableRLS();

/**
 * 성인 인증 신청(휴대폰 본인확인 전환 전 방식). 새 신청은 받지 않고, 전환 뒤 30일이 지나면 표를 지운다.
 */
export const adultVerifications = pgTable(
  "adult_verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    birthYear: integer("birth_year").notNull(),
    /** pending | approved | rejected */
    status: text("status").notNull().default("pending"),
    note: text("note").notNull().default(""),
    reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("adult_verifications_status_idx").on(t.status, t.createdAt)],
).enableRLS();

/** 고정 창(window) 요청 빈도 제한 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true, precision: 3 }).notNull(),
}).enableRLS();

/**
 * 아른 새해 운세의 '내 사주'. 회원이 저장을 눌렀을 때만 생기고 한 명에 하나다. 생년월일과 성별은 기본 프로필(user)의 값을 쓴다.
 * 마이페이지 > 내 사주에서 지우거나 탈퇴하면 함께 지워진다 (lib/fortune/profile.ts).
 */
export const sajuProfiles = pgTable("saju_profiles", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  /** HH:MM (한국 시각). 모르면 null */
  birthTime: text("birth_time"),
  /** 넣은 달력: solar | lunar. 기본 프로필에는 양력으로 바꾼 날짜가 들어간다 */
  calendar: text("calendar").notNull().$type<"solar" | "lunar">(),
  leapMonth: boolean("leap_month").notNull().default(false),
  /** 저장한 때의 계산 결과와 규칙. 규칙을 고쳐도 저장한 결과는 그대로 보여 준다 */
  result: jsonb("result").$type<SajuResult>().notNull(),
  ruleVersion: text("rule_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/** 새해 운세의 일별 합계. 누가 보았는지는 남기지 않는다 (lib/fortune/usage.ts) */
export const fortuneDailyTotals = pgTable("fortune_daily_totals", {
  /** 한국 날짜 YYYY-MM-DD */
  day: text("day").notNull(),
  /** saju | star | tarot */
  kind: text("kind").notNull(),
  member: boolean("member").notNull(),
  views: integer("views").notNull().default(0),
  turns: integer("turns").notNull().default(0),
  saves: integer("saves").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.kind, t.member] })]).enableRLS();

/** 관리자 조치 기록 (내부용, 사용자에게 보이지 않는다) */
export const adminActions = pgTable(
  "admin_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminId: text("admin_id").references(() => user.id, { onDelete: "set null" }),
    /** character | user | comment | post | image | report ... */
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    action: text("action").notNull(),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("admin_actions_target_idx").on(t.targetType, t.targetId, t.createdAt)],
).enableRLS();

/** 검색어 로그 (인기 검색어 집계) */
export const searchLogs = pgTable(
  "search_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    query: text("query").notNull(),
    userId: text("user_id"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("search_logs_created_idx").on(t.createdAt)],
).enableRLS();

/** 탈퇴 이력: 같은 이메일로 일정 기간 재가입을 막는다 (이메일은 해시로만 보관) */
export const deletedAccounts = pgTable("deleted_accounts", {
  emailHash: text("email_hash").primaryKey(),
  reason: text("reason").notNull().default(""),
  deletedAt: timestamp("deleted_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/**
 * 지울 저장소 파일 대기열 (lib/storage-cleanup.ts). 행을 지우거나 이미지를 바꿀 때 놓은 파일을 쌓고, 매일 정기 작업이
 * 아직 쓰는 곳이 없는 파일만 지운다. key는 파일 하나(gen/<사용자>/<파일>)거나 /로 끝나는 폴더(탈퇴 계정·지운 대화방의 파일 전부)다.
 * 저장소 요청이 실패한 행은 남겨 다음 날 다시 지운다.
 */
export const storageDeletions = pgTable("storage_deletions", {
  key: text("key").primaryKey(),
  /** 실패한 횟수 */
  attempts: integer("attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/** 운영 중 바꾸는 설정값 (lib/settings.ts) */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}).enableRLS();

/** 소셜 인증 서버 복귀 집계. 운영 진단용 일별 횟수만 보관하며 개별 이벤트·계정과 연결하지 않는다. */
export const socialCallbackCounts = pgTable("social_callback_counts", {
  day: text("day").notNull(),
  provider: text("provider").notNull(),
  device: text("device").notNull(),
  outcome: text("outcome").notNull(),
  total: integer("total").notNull().default(1),
}, t => [primaryKey({ columns: [t.day, t.provider, t.device, t.outcome] })]).enableRLS();

/**
 * 날짜별 재방문·이용 집계 (lib/reader-daily.ts). 회원·방·대화와 연결되는 값은 두지 않고 숫자만 남긴다.
 * 날이 끝난 뒤 한 번만 적으므로 나중에 방을 지우거나 탈퇴해도 지난 숫자가 바뀌지 않는다.
 */
export const readerDaily = pgTable("reader_daily", {
  /** KST YYYY-MM-DD */
  day: text("day").notNull(),
  /** lib/reader-metrics.ts READER_METRICS */
  metric: text("metric").notNull(),
  total: integer("total").notNull(),
}, t => [primaryKey({ columns: [t.day, t.metric] })]).enableRLS();

/** 무료 답변을 다 쓴 뒤 고른 대화 의견의 날짜별 횟수. 누가 어느 방에서 골랐는지는 남기지 않는다. */
export const talkOpinions = pgTable("talk_opinions", {
  /** KST YYYY-MM-DD */
  day: text("day").notNull(),
  modelId: text("model_id").notNull(),
  /** good | bad | bad:<답변 평가 사유> (lib/return-visit.ts) */
  answer: text("answer").notNull(),
  total: integer("total").notNull().default(1),
}, t => [primaryKey({ columns: [t.day, t.modelId, t.answer] })]).enableRLS();

/**
 * 재방문 메일 (lib/return-mail.ts). 회원마다 하루 한 줄이라 하루 두 번 보내지 않는다. 90일이 지나면 지운다.
 * id는 메일의 수신 거부 주소에 들어간다.
 */
export const returnReminders = pgTable("return_reminders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  /** 보내는 날 (KST YYYY-MM-DD) */
  day: text("day").notNull(),
  /** asked: 회원이 신청 | test: 첫날 이용자 중 보내는 쪽 | control: 보내지 않는 비교군 | failed: 발송 실패 */
  kind: text("kind").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true, precision: 3 }),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}, t => [uniqueIndex("return_reminders_user_day_idx").on(t.userId, t.day), index("return_reminders_day_idx").on(t.day)]).enableRLS();

// ── 방문 분석 (lib/analytics) ───────────────────────────────────────────

/**
 * 방문 세션. 방문 분석을 끄지 않은 방문자는 브라우저에 저장한 방문자 ID로 방문을 이어 보고(consent=true),
 * 끈 방문은 탭을 닫으면 사라지는 임시 ID로 페이지 조회만 센다(consent=false, visitorId 없음, 클릭·이벤트 없음).
 * 2026-12-11 전에는 쿠키 배너에서 '모두 허용'을 고른 방문만 consent=true였고, 그 뒤로는 기본이 true다(설정 > 방문 분석에서 끄면 false).
 * userId는 consent=true인 방문자가 로그인했을 때만 채운다. 1년이 지나면 지운다(cron, lib/analytics/retention.ts).
 */
export const analyticsSessions = pgTable(
  "analytics_sessions",
  {
    /** 브라우저가 만든 무작위 ID (lib/analytics/tracker.ts) */
    id: text("id").primaryKey(),
    visitorId: text("visitor_id"),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    consent: boolean("consent").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    /** 첫 페이지 경로 (쿼리 제외) */
    landingPath: text("landing_path").notNull().default(""),
    /** 바깥 사이트에서 들어왔을 때의 이전 페이지 주소(쿼리 제외)와 호스트 */
    referrer: text("referrer").notNull().default(""),
    referrerHost: text("referrer_host").notNull().default(""),
    utmSource: text("utm_source").notNull().default(""),
    utmMedium: text("utm_medium").notNull().default(""),
    utmCampaign: text("utm_campaign").notNull().default(""),
    utmTerm: text("utm_term").notNull().default(""),
    utmContent: text("utm_content").notNull().default(""),
    /** mobile | tablet | desktop */
    device: text("device").notNull().default("desktop"),
    /** 브라우저 이름 (인앱 브라우저는 '카카오톡 인앱' 등, lib/analytics/user-agent.ts) */
    browser: text("browser").notNull().default(""),
    os: text("os").notNull().default(""),
    screenWidth: integer("screen_width"),
    screenHeight: integer("screen_height"),
    language: text("language").notNull().default(""),
    timezone: text("timezone").notNull().default(""),
    /** Vercel이 붙이는 접속 위치 헤더 (ISO 국가 코드, 시도, 시) */
    country: text("country").notNull().default(""),
    region: text("region").notNull().default(""),
    city: text("city").notNull().default(""),
    pageviews: integer("pageviews").notNull().default(0),
    /** 클릭·이벤트 수 */
    events: integer("events").notNull().default(0),
  },
  (t) => [
    index("analytics_sessions_started_idx").on(t.startedAt),
    index("analytics_sessions_visitor_idx").on(t.visitorId, t.startedAt),
    index("analytics_sessions_user_idx").on(t.userId),
    // 작품별 유입(제작자 통계). 방문의 대부분인 수집기의 /tags 유입은 빼서 작게 둔다.
    index("analytics_sessions_landing_idx").on(t.landingPath, t.startedAt).where(sql`${t.landingPath} <> '/tags'`),
  ],
).enableRLS();

/**
 * 방문 중 일어난 일. pageview(페이지 조회, 나갈 때 체류 시간·스크롤 깊이를 채운다) | click(클릭 위치·대상) | event(가입·결제 등 이름 있는 행동).
 * 입력값·대화 내용은 담지 않는다. 180일이 지나면 지운다(cron).
 */
export const analyticsEvents = pgTable(
  "analytics_events",
  {
    /** 브라우저가 만든 무작위 ID (페이지를 나갈 때 같은 ID로 체류 시간을 고친다) */
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => analyticsSessions.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    /** event의 이름 (sign_up, purchase …) */
    name: text("name").notNull().default(""),
    path: text("path").notNull(),
    /** 허용한 쿼리만 남긴 검색 문자열 (?tab=charge 등, lib/analytics/sanitize.ts) */
    search: text("search").notNull().default(""),
    title: text("title").notNull().default(""),
    /** pageview: 화면을 실제로 보고 있던 시간 */
    durationMs: integer("duration_ms"),
    /** pageview: 가장 깊이 내려간 위치(0~100%) */
    scrollDepth: integer("scroll_depth"),
    /** click: 좌표·대상, event: 속성 (lib/analytics/types.ts) */
    props: jsonb("props").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    index("analytics_events_session_idx").on(t.sessionId, t.createdAt),
    index("analytics_events_created_idx").on(t.createdAt),
    index("analytics_events_path_idx").on(t.type, t.path, t.createdAt),
  ],
).enableRLS();

/** 임시 대화 ID는 이관·만료 시 제거한다. 분석을 허용한 방문과 시점만 연결하며 대화 내용·쿠키·인증 번호는 기록하지 않는다. */
export const adGuestTrials = pgTable("ad_guest_trials", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: text("session_id").notNull().references(() => analyticsSessions.id, { onDelete: "cascade" }),
  guestId: uuid("guest_id").unique().references(() => guestChats.id, { onDelete: "set null" }),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
  roomId: uuid("room_id").unique().references(() => chatRooms.id, { onDelete: "set null" }),
  importedThrough: timestamp("imported_through", { withTimezone: true, precision: 3 }),
}, t => [
  index("ad_guest_trials_session_idx").on(t.sessionId),
  index("ad_guest_trials_first_idx").on(t.firstAt),
  index("ad_guest_trials_user_idx").on(t.userId),
]).enableRLS();

/** 원화 기준 매체 실지출. 지출 0원과 미입력은 구분한다. */
export const adDailyCosts = pgTable("ad_daily_costs", {
  creative: text("creative").notNull(),
  day: date("day").notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  // amount는 화면에 쓸 금액이다. 수동 보정 중에도 매체의 최신 원본을 따로 보존한다.
  fixed: boolean("fixed").notNull().default(false),
  reportedAmount: bigint("reported_amount", { mode: "number" }),
  reportedAt: timestamp("reported_at", { withTimezone: true, precision: 3 }),
  reportedVia: text("reported_via"),
  ...timestamps,
}, t => [primaryKey({ columns: [t.creative, t.day] })]).enableRLS();

/** 매체별 마지막 수집 상태. 구글 스크립트는 광고비 전송 전용 키의 해시만 보관한다. */
export const adCostSyncs = pgTable("ad_cost_syncs", {
  channel: text("channel").primaryKey(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true, precision: 3 }),
  succeededAt: timestamp("succeeded_at", { withTimezone: true, precision: 3 }),
  through: date("through"),
  via: text("via"),
  issue: text("issue"),
  scriptKeyHash: text("script_key_hash"),
}).enableRLS();

/**
 * 사내 업무 플랫폼(AX) 읽기 길의 접근 기록 (lib/ax-export/read.ts). 표·칸·거른 칸의 이름과 줄 수만 남기고 값은 남기지 않는다.
 * 2년 뒤 지운다(cron).
 */
export const axReadLog = pgTable(
  "ax_read_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** ok: 줄이 나감 · rejected: 잘못된 요청 · failed: 읽기 실패 */
    outcome: text("outcome").notNull(),
    /** null이면 표 목록 */
    tableName: text("table_name"),
    columnNames: jsonb("column_names").$type<string[]>(),
    filterColumns: jsonb("filter_columns").$type<string[]>(),
    rowCount: integer("row_count"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("ax_read_log_created_idx").on(t.createdAt)],
).enableRLS();

export type User = typeof user.$inferSelect;
export type Character = typeof characters.$inferSelect;
export type ChatRoom = typeof chatRooms.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type AiModel = typeof aiModels.$inferSelect;
export type ImageModel = typeof imageModels.$inferSelect;
export type Persona = typeof personas.$inferSelect;
export type UserNote = typeof userNotes.$inferSelect;
export type RoomMemory = typeof roomMemories.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type BillingCard = typeof billingCards.$inferSelect;
export type UserPass = typeof userPasses.$inferSelect;
export type Notice = typeof notices.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Post = typeof posts.$inferSelect;
export type ImageGeneration = typeof imageGenerations.$inferSelect;

/**
 * 관리자가 고친 이벤트(lib/event-store.ts). data는 lib/events.ts의 SiteEvent를 JSON으로(시각은 ISO 문자열).
 * 행이 없는 이벤트는 코드의 EVENTS를 그대로 쓴다. 주소(slug)는 바꾸지 않는다.
 */
export const siteEvents = pgTable("site_events", {
  slug: text("slug").primaryKey(),
  data: jsonb("data").notNull(),
  /** 바로 내리기. 켜면 목록과 페이지에서 사라지고 받기도 막힌다 */
  hidden: boolean("hidden").notNull().default(false),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();

/** 저장할 때마다 남기는 판. 관리 화면에서 예전 판으로 되돌린다 */
export const siteEventRevisions = pgTable(
  "site_event_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    data: jsonb("data").notNull(),
    editorId: text("editor_id").references(() => user.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("site_event_revisions_slug_idx").on(t.slug, t.createdAt)],
).enableRLS();
export * from "./mobile";
export * from "./mobile-auth";
export * from "./mobile-access";
export * from "./mobile-commerce";
export * from "./mobile-runtime";
export * from "./mobile-media";
