import "server-only";
import { cache } from "react";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import type { GameConfig } from "@/lib/validation/game";
import { messageCases } from "@/db/mobile-access";
import {
  adminActions,
  aiModels,
  aiUsage,
  banners,
  categories,
  characters,
  characterTags,
  chatRooms,
  comments,
  couponRedemptions,
  coupons,
  feedbackThreads,
  homeSections,
  identityVerifications,
  imageGenerations,
  imageModels,
  messageFeedback,
  messages,
  notices,
  orderRefunds,
  refundRequests,
  orders,
  payoutRequests,
  pointTransactions,
  postComments,
  posts,
  reports,
  session,
  starTransactions,
  tagRequests,
  tags,
  user,
  venicePrices,
} from "@/db/schema";
import { reportMembers } from "@/lib/analytics/audience";
import { publicLikeCount } from "@/lib/like-counts";
import { WITHDRAWN_CREATOR_ID } from "@/lib/config";
import { creatorStats } from "@/lib/creator";
import { pinnedTagOf } from "@/lib/discover";
import { adultExpiresAtSql, adultValidSql, identityVerifiedSql } from "@/lib/identity/sql";
import { REPORT_TARGETS, type ReportTarget } from "@/lib/moderation";
import { REAL_ORDER_PROVIDERS, TEST_ORDER_PROVIDERS } from "@/lib/payment-types";
import { getWallet, kstDay, shiftDay } from "@/lib/points";
import { refundDueAt } from "@/lib/refund-policy";
import { getSetting, type SettingKey } from "@/lib/settings";

/*
 * 관리자 콘솔 조회. 모든 함수는 요청 시점에만 실행한다(connection).
 * 권한 확인은 호출하는 페이지에서 requireAdmin()으로 먼저 한다.
 */

export const ADMIN_PAGE_SIZE = 30;

export type Paged<T> = { items: T[]; page: number; hasNext: boolean };

function paged<T>(rows: T[], page: number, size = ADMIN_PAGE_SIZE): Paged<T> {
  return { items: rows.slice(0, size), page, hasNext: rows.length > size };
}

const offsetOf = (page: number, size = ADMIN_PAGE_SIZE) => (page - 1) * size;

/** ?page= 값 → 1 이상 정수 */
export function parsePage(raw: unknown) {
  const n = Number(typeof raw === "string" ? raw : 1);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 10_000) : 1;
}

/** 검색 파라미터 하나를 문자열로 (배열이면 첫 값) */
export function param(raw: string | string[] | undefined, max = 100) {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (v ?? "").trim().slice(0, max);
}

/** 허용 값 중 하나로 고른다 */
export function pick<T extends string>(raw: string | string[] | undefined, allowed: readonly T[], fallback: T): T {
  const v = param(raw);
  return (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** ILIKE 패턴에서 사용자 입력을 그대로 비교하도록 이스케이프 */
function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, "\\$&")}%`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID_RE.test(v);

const kstStart = (day: string) => new Date(`${day}T00:00:00+09:00`);

// ── 대시보드 ────────────────────────────────────────────────────────────

/**
 * 분기로 복사된 지난 메시지(원래 시각 유지)는 새 방이 만들어지기 전 시각이라 이 조건으로 뺀다. messages와 chat_rooms를 조인해서 쓴다.
 * 복사된 답변을 분기 방에서 다시 받아 model_id가 채워져도 원래 시각이 남으므로 함께 빠진다.
 */
const notBranchCopy = sql`not ${chatRooms.adminTest} and ${messages.createdAt} >= ${chatRooms.createdAt}`;

/** 오늘(KST)과 최근 7일(오늘 포함) 지표. 메시지·답변 수는 분기 복사본을 빼고 센다. */
export async function adminDashboard() {
  await connection();
  const today = kstDay();
  const todayStart = kstStart(today);
  const weekStart = kstStart(shiftDay(today, -6));
  const t = todayStart.toISOString();
  const paidOrder = inArray(orders.provider, [...REAL_ORDER_PROVIDERS]);
  const testOrder = inArray(orders.provider, [...TEST_ORDER_PROVIDERS]);
  const counted = sql`${user.id} in (with ${reportMembers()} select id from members)`;

  const [signups, activity, revenue, drip, images, pending, modelUsage, feedback, modelNames] = await Promise.all([
    db
      .select({
        // 방문 분석·광고비·가입과 같은 회원만 센다. 전체 계정 수는 따로 보여 준다.
        today: sql<number>`count(*) filter (where ${counted} and ${user.createdAt} >= ${t}::timestamptz)::int`,
        week: sql<number>`count(*) filter (where ${counted} and ${user.createdAt} >= ${weekStart.toISOString()}::timestamptz)::int`,
        total: sql<number>`count(*) filter (where ${counted})::int`,
        accounts: sql<number>`count(*)::int`,
      })
      .from(user),
    db
      .select({
        activeToday: sql<number>`count(distinct ${chatRooms.userId}) filter (where ${messages.createdAt} >= ${t}::timestamptz)::int`,
        activeWeek: sql<number>`count(distinct ${chatRooms.userId})::int`,
        messagesToday: sql<number>`count(*) filter (where ${messages.createdAt} >= ${t}::timestamptz)::int`,
        messagesWeek: sql<number>`count(*)::int`,
      })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(and(eq(messages.role, "user"), gte(messages.createdAt, weekStart), notBranchCopy)),
    db
      .select({
        // 모의 결제·토스 심사·퍼스트페이 개발계(가상 승인)는 매출에서 빼고 따로 보여 준다
        today: sql<number>`coalesce(sum(${orders.amount} - ${orders.refundedAmount}) filter (where ${orders.paidAt} >= ${t}::timestamptz and ${paidOrder}), 0)::bigint`.mapWith(Number),
        week: sql<number>`coalesce(sum(${orders.amount} - ${orders.refundedAmount}) filter (where ${paidOrder}), 0)::bigint`.mapWith(Number),
        weekOrders: sql<number>`count(*) filter (where ${paidOrder})::int`,
        mockWeek: sql<number>`coalesce(sum(${orders.amount} - ${orders.refundedAmount}) filter (where ${testOrder}), 0)::bigint`.mapWith(Number),
      })
      .from(orders)
      .where(and(eq(orders.status, "paid"), gte(orders.paidAt, weekStart))),
    // 순사용량 = 차감 - 환불 (만료·운영자 조정 제외)
    db
      .select({
        paidToday: sql<number>`coalesce(-sum(${pointTransactions.amount} - ${pointTransactions.bonusAmount}) filter (where ${pointTransactions.createdAt} >= ${t}::timestamptz), 0)::bigint`.mapWith(Number),
        bonusToday: sql<number>`coalesce(-sum(${pointTransactions.bonusAmount}) filter (where ${pointTransactions.createdAt} >= ${t}::timestamptz), 0)::bigint`.mapWith(Number),
        paidWeek: sql<number>`coalesce(-sum(${pointTransactions.amount} - ${pointTransactions.bonusAmount}), 0)::bigint`.mapWith(Number),
        bonusWeek: sql<number>`coalesce(-sum(${pointTransactions.bonusAmount}), 0)::bigint`.mapWith(Number),
      })
      .from(pointTransactions)
      .where(
        and(
          gte(pointTransactions.createdAt, weekStart),
          or(
            // 결제 환불 회수(order_refund)는 사용이 아니라 지급 취소라 뺀다.
            and(lt(pointTransactions.amount, 0), sql`${pointTransactions.type} not in ('expire', 'admin', 'order_refund')`),
            eq(pointTransactions.type, "refund"),
          ),
        ),
      ),
    db
      .select({
        today: sql<number>`count(*) filter (where ${imageGenerations.createdAt} >= ${t}::timestamptz)::int`,
        week: sql<number>`count(*)::int`,
      })
      .from(imageGenerations)
      .where(gte(imageGenerations.createdAt, weekStart)),
    adminPendingCounts(),
    db
      .select({ modelId: messages.modelId, replies: sql<number>`count(*)::int` })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(and(eq(messages.role, "assistant"), gte(messages.createdAt, weekStart), notBranchCopy))
      .groupBy(messages.modelId)
      .orderBy(desc(sql`count(*)`))
      .limit(20),
    db
      .select({
        modelId: messageFeedback.modelId,
        likes: sql<number>`count(*) filter (where ${messageFeedback.rating} = 'like')::int`,
        dislikes: sql<number>`count(*) filter (where ${messageFeedback.rating} = 'dislike')::int`,
      })
      .from(messageFeedback)
      // 답변 수와 같은 기준: 분기 복사본(다시 받아 model_id가 채워진 것 포함)에 단 평가는 뺀다.
      .innerJoin(messages, eq(messages.id, messageFeedback.messageId))
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(and(gte(messageFeedback.createdAt, weekStart), notBranchCopy))
      .groupBy(messageFeedback.modelId),
    db.select({ id: aiModels.id, name: aiModels.name }).from(aiModels),
  ]);

  const names = new Map(modelNames.map((m) => [m.id, m.name]));
  const fb = new Map(feedback.map((f) => [f.modelId ?? "", f]));
  const models = modelUsage.map((m) => {
    const f = fb.get(m.modelId ?? "");
    return {
      modelId: m.modelId ?? "",
      name: m.modelId ? (names.get(m.modelId) ?? m.modelId) : "(모델 기록 없음)",
      replies: m.replies,
      likes: f?.likes ?? 0,
      dislikes: f?.dislikes ?? 0,
    };
  });

  return {
    today,
    signups: signups[0] ?? { today: 0, week: 0, total: 0 },
    activity: activity[0] ?? { activeToday: 0, activeWeek: 0, messagesToday: 0, messagesWeek: 0 },
    revenue: revenue[0] ?? { today: 0, week: 0, weekOrders: 0, mockWeek: 0 },
    drip: drip[0] ?? { paidToday: 0, bonusToday: 0, paidWeek: 0, bonusWeek: 0 },
    images: images[0] ?? { today: 0, week: 0 },
    pending,
    models,
  };
}

/** 손익 모델의 완주 기준: 캐릭터 1개와 대화 150회 */
export const COMPLETION_ANSWERS = 150;
/** 대화 길이 분포에서 도달 비율을 보는 답변 수 */
export const CONVERSATION_MILESTONES = [50, COMPLETION_ANSWERS, 300, 600] as const;

/**
 * 최근 30일(오늘 포함, KST) 대화 길이 분포. 대화방은 이용자 × 캐릭터 단위로, 같은 캐릭터와 연 여러 방(새 대화·분기)을 합친다.
 * - 대화 1회 = AI 답변 행 1개. 다시 받기는 같은 행을 고쳐 쓰므로 1회로 센다.
 * - 분기로 복사한 답변은 원래 방에서 이미 셌으므로 뺀다. 복사본은 원래 시각을 유지해 새 방보다 이르다(랭킹 집계와 같은 기준).
 *   분기 방에서 복사된 답변을 다시 받아 model_id가 채워져도 원래 답변의 다시 받기라 함께 빠진다.
 * - 무료·유료는 답변을 만든 모델의 현재 차감 드립(0이면 무료, 카탈로그에 없으면 유료)으로 나눈다. 둘 다 쓴 대화방은 양쪽에 들어가고, 그 모델로 만든 답변만 센다.
 */
export async function adminConversationLengths() {
  await connection();
  const today = kstDay();
  const from = shiftDay(today, -29);

  // created_at 범위로 messages_created_idx를 타고 30일 치만 읽는다.
  const conversations = db
    .select({
      answers: sql<number>`count(*)`.as("answers"),
      freeAnswers: sql<number>`count(*) filter (where ${aiModels.cost} = 0)`.as("free_answers"),
    })
    .from(messages)
    .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
    .leftJoin(aiModels, eq(aiModels.id, messages.modelId))
    .where(
      and(
        eq(messages.role, "assistant"),
        gte(messages.createdAt, kstStart(from)),
        notBranchCopy,
      ),
    )
    .groupBy(chatRooms.userId, chatRooms.characterId)
    .as("conversations");

  // n = 대화방별 답변 수. 0이면 그 구분(무료·유료)에서 뺀다. reached는 CONVERSATION_MILESTONES 순서다.
  const lengthStats = (n: SQL) => ({
    conversations: sql<number>`(count(*) filter (where ${n} > 0))::int`,
    median: sql<number | null>`percentile_cont(0.5) within group (order by ${n}) filter (where ${n} > 0)`,
    reached: sql<number[]>`array[${sql.join(
      CONVERSATION_MILESTONES.map((m) => sql`count(*) filter (where ${n} >= ${m})`),
      sql`, `,
    )}]::int[]`,
  });

  const [row] = await db
    .select({
      all: lengthStats(sql`${conversations.answers}`),
      free: lengthStats(sql`${conversations.freeAnswers}`),
      paid: lengthStats(sql`${conversations.answers} - ${conversations.freeAnswers}`),
    })
    .from(conversations);

  return { from, today, ...row };
}

/** 내비·대시보드·목록이 같은 요청에서 대기 건수를 공유한다. 상태 변경 후에는 새로 읽는다. */
export const adminPendingCounts = cache(async () => {
  await connection();
  const [row] = await db.select({
    reports: sql<number>`count(*)::int`,
    reportTargets: sql<number>`count(distinct (${reports.targetType}, ${reports.targetId}))::int`,
    cases: sql<number>`(select count(*)::int from ${messageCases} where ${messageCases.closedAt} is null)`,
    reviews: sql<number>`(select count(*)::int from ${characters} where ${characters.reviewStatus} = 'pending' and ${characters.status} <> 'deleted')`,
    payouts: sql<number>`(select count(*)::int from ${payoutRequests} where ${payoutRequests.status} = 'requested')`,
    payoutStars: sql<number>`(select coalesce(sum(${payoutRequests.stars}), 0)::bigint from ${payoutRequests} where ${payoutRequests.status} = 'requested')`.mapWith(Number),
    tagRequests: sql<number>`(select count(*)::int from ${tagRequests} where ${tagRequests.status} = 'pending')`,
    feedback: sql<number>`(select count(*)::int from ${feedbackThreads} where ${feedbackThreads.status} = 'waiting')`,
    refunds: sql<number>`(select count(*)::int from ${orderRefunds} where ${orderRefunds.status} = 'pending')`,
    refundRequests: sql<number>`(select count(*)::int from ${refundRequests} where ${refundRequests.status} = 'requested')`,
    refundRequestOldest: sql<Date | null>`(select min(${refundRequests.createdAt}) from ${refundRequests} where ${refundRequests.status} = 'requested')`.mapWith(refundRequests.createdAt),
  }).from(reports).where(eq(reports.status, "open"));
  const { cases, ...counts } = row;
  return { ...counts, reports: row.reports + cases, reportTargets: row.reportTargets + cases };
});

export type AdminPendingCounts = Awaited<ReturnType<typeof adminPendingCounts>>;

// ── 모델 ────────────────────────────────────────────────────────────────

export async function adminAiModels() {
  await connection();
  return db.select().from(aiModels).orderBy(asc(aiModels.sortOrder), asc(aiModels.name));
}

export async function adminImageModels() {
  await connection();
  return db.select().from(imageModels).orderBy(asc(imageModels.sortOrder), asc(imageModels.name));
}

// ── 사용자 ──────────────────────────────────────────────────────────────

export const USER_FILTERS = ["all", "admin", "suspended", "adult", "creator"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

export async function adminUsers(opts: { q: string; filter: UserFilter; page: number }) {
  await connection();
  const now = new Date();
  // 탈퇴한 제작자 시스템 계정(로그인 수단 없음)은 목록에서 뺀다.
  const conditions: (SQL | undefined)[] = [ne(user.id, WITHDRAWN_CREATOR_ID)];
  if (opts.q) {
    const p = likePattern(opts.q);
    conditions.push(or(ilike(user.email, p), ilike(user.name, p), eq(user.id, opts.q)));
  }
  if (opts.filter === "admin") conditions.push(eq(user.role, "admin"));
  if (opts.filter === "suspended") conditions.push(gt(user.suspendedUntil, now));
  if (opts.filter === "adult") conditions.push(adultValidSql);
  if (opts.filter === "creator") conditions.push(ne(user.creatorGrade, "none"));

  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: user.role,
      points: user.points,
      stars: user.stars,
      creatorGrade: user.creatorGrade,
      adultVerified: sql<boolean>`coalesce(${adultValidSql}, false)`,
      suspendedUntil: user.suspendedUntil,
      deletionRequestedAt: user.deletionRequestedAt,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(and(...conditions))
    .orderBy(desc(user.createdAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offsetOf(opts.page));
  return paged(rows, opts.page);
}

/** 사용자 상세: 지갑·최근 거래·받은 신고·세션 등 */
export async function adminUserDetail(id: string) {
  await connection();
  const [row] = await db.select().from(user).where(eq(user.id, id));
  if (!row) return null;

  const receivedReports = or(
    and(eq(reports.targetType, "user"), eq(reports.targetId, id)),
    and(
      eq(reports.targetType, "character"),
      sql`${reports.targetId} in (select ${characters.id}::text from ${characters} where ${characters.creatorId} = ${id})`,
    ),
    and(
      eq(reports.targetType, "comment"),
      sql`${reports.targetId} in (select ${comments.id}::text from ${comments} where ${comments.userId} = ${id})`,
    ),
    and(eq(reports.targetType, "post"), sql`${reports.targetId} in (select ${posts.id}::text from ${posts} where ${posts.authorId} = ${id})`),
    and(
      eq(reports.targetType, "post_comment"),
      sql`${reports.targetId} in (select ${postComments.id}::text from ${postComments} where ${postComments.userId} = ${id})`,
    ),
    and(
      eq(reports.targetType, "image"),
      sql`${reports.targetId} in (select ${imageGenerations.id}::text from ${imageGenerations} where ${imageGenerations.userId} = ${id})`,
    ),
  );

  const [wallet, pointTx, starTx, stats, sessions, reportRows, adult, orderStats, characterCount] = await Promise.all([
    getWallet(id),
    db
      .select()
      .from(pointTransactions)
      .where(eq(pointTransactions.userId, id))
      .orderBy(desc(pointTransactions.createdAt))
      .limit(15),
    db.select().from(starTransactions).where(eq(starTransactions.userId, id)).orderBy(desc(starTransactions.createdAt)).limit(10),
    creatorStats(id),
    db
      .select({ value: count() })
      .from(session)
      .where(and(eq(session.userId, id), gt(session.expiresAt, new Date()))),
    db
      .select({
        id: reports.id,
        targetType: reports.targetType,
        targetId: reports.targetId,
        reason: reports.reason,
        detail: reports.detail,
        status: reports.status,
        createdAt: reports.createdAt,
        reporterName: user.name,
      })
      .from(reports)
      .innerJoin(user, eq(user.id, reports.reporterId))
      .where(receivedReports)
      .orderBy(desc(reports.createdAt))
      .limit(20),
    db
      .select({
        status: identityVerifications.status,
        purpose: identityVerifications.purpose,
        provider: identityVerifications.provider,
        createdAt: identityVerifications.createdAt,
      })
      .from(identityVerifications)
      .where(and(eq(identityVerifications.userId, id), ne(identityVerifications.purpose, "creator")))
      .orderBy(desc(identityVerifications.createdAt))
      .limit(1),
    db
      .select({ value: count(), amount: sql<number>`coalesce(sum(${orders.amount} - ${orders.refundedAmount}), 0)::bigint`.mapWith(Number) })
      .from(orders)
      .where(and(eq(orders.userId, id), eq(orders.status, "paid"), inArray(orders.provider, [...REAL_ORDER_PROVIDERS]))),
    db
      .select({ value: count() })
      .from(characters)
      .where(and(eq(characters.creatorId, id), ne(characters.status, "deleted"))),
  ]);

  return {
    user: row,
    wallet,
    pointTx,
    starTx,
    stats,
    activeSessions: sessions[0]?.value ?? 0,
    reports: reportRows,
    identityRequest: adult[0] ?? null,
    paidOrders: { count: orderStats[0]?.value ?? 0, amount: orderStats[0]?.amount ?? 0 },
    characterCount: characterCount[0]?.value ?? 0,
  };
}

// ── 캐릭터 ──────────────────────────────────────────────────────────────

export const CHARACTER_FILTERS = ["all", "pending", "rejected", "hidden", "violated", "adult", "official", "exclusive", "deleted"] as const;
export type CharacterFilter = (typeof CHARACTER_FILTERS)[number];
export const CHARACTER_SORTS = ["recent", "reports", "chats"] as const;
export type CharacterSort = (typeof CHARACTER_SORTS)[number];

const openCharacterReports = sql<number>`(select count(*) from ${reports} where ${reports.targetType} = 'character' and ${reports.targetId} = ${characters.id}::text and ${reports.status} = 'open')::int`;
const totalCharacterReports = sql<number>`(select count(*) from ${reports} where ${reports.targetType} = 'character' and ${reports.targetId} = ${characters.id}::text)::int`;

export async function adminCharacters(opts: { q: string; filter: CharacterFilter; sort: CharacterSort; page: number }) {
  await connection();
  const conditions: (SQL | undefined)[] = [];
  if (opts.filter === "deleted") conditions.push(eq(characters.status, "deleted"));
  else conditions.push(ne(characters.status, "deleted"));
  if (opts.filter === "pending") conditions.push(eq(characters.reviewStatus, "pending"));
  if (opts.filter === "rejected") conditions.push(eq(characters.reviewStatus, "rejected"));
  if (opts.filter === "hidden") conditions.push(eq(characters.moderation, "hidden"));
  if (opts.filter === "violated") conditions.push(eq(characters.moderation, "violated"));
  if (opts.filter === "adult") conditions.push(eq(characters.isAdult, true));
  if (opts.filter === "official") conditions.push(eq(characters.isOfficial, true));
  if (opts.filter === "exclusive") conditions.push(eq(characters.isExclusive, true));
  if (opts.q) {
    const p = likePattern(opts.q);
    conditions.push(or(ilike(characters.name, p), ilike(user.name, p), ilike(user.email, p), isUuid(opts.q) ? eq(characters.id, opts.q) : undefined));
  }

  const order =
    opts.sort === "reports"
      ? [desc(openCharacterReports), desc(totalCharacterReports), desc(characters.createdAt)]
      : opts.sort === "chats"
        ? [desc(characters.chatCount), desc(characters.createdAt)]
        : // 심사 대기는 오래된 순으로 처리한다
          opts.filter === "pending"
          ? [asc(characters.updatedAt)]
          : [desc(characters.createdAt)];

  const rows = await db
    .select({
      id: characters.id,
      name: characters.name,
      description: characters.description,
      tagline: characters.tagline,
      imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
      coverImage: characters.coverImage,
      creatorId: characters.creatorId,
      creatorName: user.name,
      creatorEmail: user.email,
      status: characters.status,
      visibility: characters.visibility,
      isAdult: characters.isAdult,
      isOfficial: characters.isOfficial,
      isExclusive: characters.isExclusive,
      boostUntil: characters.boostUntil,
      moderation: characters.moderation,
      reviewStatus: characters.reviewStatus,
      reviewNote: characters.reviewNote,
      gameForReview: sql<GameConfig | null>`case when ${characters.reviewStatus} = 'pending' and ${characters.status} = 'published'
        then ${characters.chatSettings}->'game' end`,
      actionLog: sql<string>`coalesce((
        select string_agg(line, E'\n' order by at desc) from (
          select ${adminActions.createdAt} as at,
            '[' || to_char(${adminActions.createdAt} at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') || ' '
              || coalesce((select ${user.name} from ${user} where ${user.id} = ${adminActions.adminId}), '알 수 없음') || '] '
              || ${adminActions.action} || coalesce(': ' || nullif(${adminActions.note}, ''), '') as line
          from ${adminActions}
          where ${adminActions.targetType} = 'character' and ${adminActions.targetId} = ${characters.id}::text
          order by ${adminActions.createdAt} desc limit 20
        ) recent
      ), '')`,
      chatCount: characters.chatCount,
      likeCount: publicLikeCount,
      createdAt: characters.createdAt,
      updatedAt: characters.updatedAt,
      publishedAt: characters.publishedAt,
      openReports: openCharacterReports,
      totalReports: totalCharacterReports,
    })
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(...conditions))
    .orderBy(...order)
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offsetOf(opts.page));
  return paged(rows, opts.page);
}

export type AdminCharacterRow = Awaited<ReturnType<typeof adminCharacters>>["items"][number];

// ── 신고 ────────────────────────────────────────────────────────────────

export const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

type ContextMessage = { id: string; role: string; content: string; createdAt: Date };

export type ReportTargetPreview =
  | {
      kind: "character";
      id: string;
      name: string;
      description: string;
      imageUrl: string | null;
      authorId: string;
      authorName: string;
      moderation: string;
      status: string;
      visibility: string;
      isAdult: boolean;
    }
  | {
      kind: "comment";
      content: string;
      authorId: string;
      authorName: string;
      characterId: string;
      characterName: string;
      createdAt: Date;
    }
  | {
      kind: "message";
      id: string;
      role: string;
      content: string;
      roomId: string;
      ownerId: string;
      ownerName: string;
      characterId: string;
      characterName: string;
      characterModeration: string;
      createdAt: Date;
      editedAt: Date | null;
      before: ContextMessage[];
      after: ContextMessage[];
    }
  | {
      kind: "image";
      url: string;
      prompt: string;
      authorId: string;
      authorName: string;
      isAdult: boolean;
      createdAt: Date;
    }
  | {
      kind: "user";
      id: string;
      name: string;
      email: string;
      image: string | null;
      role: string;
      suspendedUntil: Date | null;
      createdAt: Date;
    }
  | {
      kind: "post";
      content: string;
      images: string[];
      authorId: string;
      authorName: string;
      moderation: string;
      createdAt: Date;
    }
  | {
      kind: "post_comment";
      content: string;
      authorId: string;
      authorName: string;
      postId: string;
      postAuthorId: string;
      createdAt: Date;
    };

export type ReportGroup = {
  targetType: ReportTarget;
  targetId: string;
  count: number;
  latestAt: Date;
  reasons: string[];
  preview: ReportTargetPreview | null;
  items: {
    id: string;
    targetType: string;
    targetId: string;
    reporterId: string;
    reporterName: string;
    reason: string;
    detail: string;
    status: string;
    adminNote: string;
    handledByName: string | null;
    handledAt: Date | null;
    createdAt: Date;
  }[];
};

/** 같은 대상끼리 묶은 신고 목록. 열린 신고는 건수 많은 순, 처리된 신고는 최근 순 */
export async function adminReportGroups(opts: { status: ReportStatus; type: ReportTarget | "all"; page: number }): Promise<Paged<ReportGroup>> {
  await connection();
  const where = and(eq(reports.status, opts.status), opts.type === "all" ? undefined : eq(reports.targetType, opts.type));
  const groupRows = await db
    .select({
      targetType: reports.targetType,
      targetId: reports.targetId,
      count: sql<number>`count(*)::int`,
      latestAt: sql<string>`max(${reports.createdAt})`,
      reasons: sql<string[]>`array_agg(distinct ${reports.reason})`,
    })
    .from(reports)
    .where(where)
    .groupBy(reports.targetType, reports.targetId)
    .orderBy(...(opts.status === "open" ? [desc(sql`count(*)`), desc(sql`max(${reports.createdAt})`)] : [desc(sql`max(${reports.createdAt})`)]))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offsetOf(opts.page));
  const page = paged(groupRows, opts.page);
  if (page.items.length === 0) return { ...page, items: [] };

  const handler = sql<string | null>`(select h.name from ${user} h where h.id = ${reports.handledBy})`;
  const itemRows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reporterId: reports.reporterId,
      reporterName: user.name,
      reason: reports.reason,
      detail: reports.detail,
      status: reports.status,
      adminNote: reports.adminNote,
      handledByName: handler,
      handledAt: reports.handledAt,
      createdAt: reports.createdAt,
    })
    .from(reports)
    .innerJoin(user, eq(user.id, reports.reporterId))
    .where(and(where, or(...page.items.map((g) => and(eq(reports.targetType, g.targetType), eq(reports.targetId, g.targetId))))))
    .orderBy(desc(reports.createdAt));

  const previews = await loadReportPreviews(page.items.map((g) => ({ type: g.targetType, id: g.targetId })));

  return {
    ...page,
    items: page.items.map((g) => ({
      targetType: (REPORT_TARGETS as readonly string[]).includes(g.targetType) ? (g.targetType as ReportTarget) : "character",
      targetId: g.targetId,
      count: g.count,
      latestAt: new Date(g.latestAt),
      reasons: g.reasons ?? [],
      preview: previews.get(`${g.targetType}:${g.targetId}`) ?? null,
      items: itemRows.filter((r) => r.targetType === g.targetType && r.targetId === g.targetId),
    })),
  };
}

async function loadReportPreviews(targets: { type: string; id: string }[]) {
  const ids = (type: ReportTarget, uuidOnly = true) => [
    ...new Set(targets.filter((t) => t.type === type && (!uuidOnly || isUuid(t.id))).map((t) => t.id)),
  ];
  const map = new Map<string, ReportTargetPreview>();

  const characterIds = ids("character");
  const commentIds = ids("comment");
  const messageIds = ids("message", false);
  const imageIds = ids("image");
  const userIds = ids("user", false);
  const postIds = ids("post");
  const postCommentIds = ids("post_comment");

  await Promise.all([
    characterIds.length &&
      db
        .select({
          id: characters.id,
          name: characters.name,
          description: characters.description,
          imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
          authorId: characters.creatorId,
          authorName: user.name,
          moderation: characters.moderation,
          status: characters.status,
          visibility: characters.visibility,
          isAdult: characters.isAdult,
        })
        .from(characters)
        .innerJoin(user, eq(user.id, characters.creatorId))
        .where(inArray(characters.id, characterIds))
        .then((rows) => rows.forEach((r) => map.set(`character:${r.id}`, { kind: "character", ...r }))),
    commentIds.length &&
      db
        .select({
          id: comments.id,
          content: comments.content,
          authorId: comments.userId,
          authorName: user.name,
          characterId: comments.characterId,
          characterName: characters.name,
          createdAt: comments.createdAt,
        })
        .from(comments)
        .innerJoin(user, eq(user.id, comments.userId))
        .innerJoin(characters, eq(characters.id, comments.characterId))
        .where(inArray(comments.id, commentIds))
        .then((rows) => rows.forEach(({ id, ...r }) => map.set(`comment:${id}`, { kind: "comment", ...r }))),
    messageIds.length &&
      db
        .select({
          id: messages.id,
          role: messages.role,
          content: messages.content,
          roomId: messages.roomId,
          ownerId: chatRooms.userId,
          ownerName: user.name,
          characterId: characters.id,
          characterName: characters.name,
          characterModeration: characters.moderation,
          createdAt: messages.createdAt,
          editedAt: messages.editedAt,
        })
        .from(messages)
        .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
        .innerJoin(characters, eq(characters.id, chatRooms.characterId))
        .innerJoin(user, eq(user.id, chatRooms.userId))
        .where(inArray(messages.id, messageIds))
        // 구 신고에는 맥락 선택 증명이 없다. 이후 대화를 임의로 추가하지 않는다.
        .then((rows) => rows.forEach(m => map.set(`message:${m.id}`, { kind: "message", ...m, before: [], after: [] }))),
    imageIds.length &&
      db
        .select({
          id: imageGenerations.id,
          url: imageGenerations.url,
          prompt: imageGenerations.prompt,
          authorId: imageGenerations.userId,
          authorName: user.name,
          isAdult: imageGenerations.isAdult,
          createdAt: imageGenerations.createdAt,
        })
        .from(imageGenerations)
        .innerJoin(user, eq(user.id, imageGenerations.userId))
        .where(inArray(imageGenerations.id, imageIds))
        .then((rows) => rows.forEach(({ id, ...r }) => map.set(`image:${id}`, { kind: "image", ...r }))),
    userIds.length &&
      db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          role: user.role,
          suspendedUntil: user.suspendedUntil,
          createdAt: user.createdAt,
        })
        .from(user)
        .where(inArray(user.id, userIds))
        .then((rows) => rows.forEach((r) => map.set(`user:${r.id}`, { kind: "user", ...r }))),
    postIds.length &&
      db
        .select({
          id: posts.id,
          content: posts.content,
          images: posts.images,
          authorId: posts.authorId,
          authorName: user.name,
          moderation: posts.moderation,
          createdAt: posts.createdAt,
        })
        .from(posts)
        .innerJoin(user, eq(user.id, posts.authorId))
        .where(inArray(posts.id, postIds))
        .then((rows) => rows.forEach(({ id, ...r }) => map.set(`post:${id}`, { kind: "post", ...r }))),
    postCommentIds.length &&
      db
        .select({
          id: postComments.id,
          content: postComments.content,
          authorId: postComments.userId,
          authorName: user.name,
          postId: postComments.postId,
          postAuthorId: posts.authorId,
          createdAt: postComments.createdAt,
        })
        .from(postComments)
        .innerJoin(user, eq(user.id, postComments.userId))
        .innerJoin(posts, eq(posts.id, postComments.postId))
        .where(inArray(postComments.id, postCommentIds))
        .then((rows) => rows.forEach(({ id, ...r }) => map.set(`post_comment:${id}`, { kind: "post_comment", ...r }))),
  ]);
  return map;
}

// ── 공지·배너·홈 섹션 ───────────────────────────────────────────────────

export async function adminNotices(page: number) {
  await connection();
  const now = Date.now();
  const rows = await db
    .select()
    .from(notices)
    .orderBy(desc(notices.pinned), desc(notices.publishedAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offsetOf(page));
  const state = (n: (typeof rows)[number]) =>
    !n.published ? ("hidden" as const) : n.publishedAt.getTime() > now ? ("scheduled" as const) : ("live" as const);
  return paged(
    rows.map((n) => ({ ...n, state: state(n) })),
    page,
  );
}

/** 기간·활성 여부로 본 노출 상태: live(노출 중) | off(꺼짐) | ended(종료) | scheduled(예약) */
export async function adminBanners() {
  await connection();
  const now = Date.now();
  const rows = await db.select().from(banners).orderBy(asc(banners.type), asc(banners.sortOrder), desc(banners.createdAt));
  return rows.map((b) => ({
    ...b,
    state: !b.active
      ? ("off" as const)
      : b.endsAt && b.endsAt.getTime() <= now
        ? ("ended" as const)
        : b.startsAt && b.startsAt.getTime() > now
          ? ("scheduled" as const)
          : ("live" as const),
  }));
}

export async function adminHomeSections() {
  await connection();
  const [sections, cats] = await Promise.all([
    db.select().from(homeSections).orderBy(asc(homeSections.sortOrder), asc(homeSections.createdAt)),
    db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.sortOrder)),
  ]);
  return { sections, categories: cats };
}

// ── 쿠폰 ────────────────────────────────────────────────────────────────

/** 쿠폰 상태: off(비활성) | ended(기간 종료) | soldOut(소진) | scheduled(예정) | live(사용 가능) */
export async function adminCoupons(page: number) {
  await connection();
  const now = Date.now();
  const [rows, recent] = await Promise.all([
    db
      .select()
      .from(coupons)
      .orderBy(desc(coupons.createdAt))
      .limit(ADMIN_PAGE_SIZE + 1)
      .offset(offsetOf(page)),
    db
      .select({
        code: couponRedemptions.code,
        userId: couponRedemptions.userId,
        userName: user.name,
        userEmail: user.email,
        createdAt: couponRedemptions.createdAt,
      })
      .from(couponRedemptions)
      .innerJoin(user, eq(user.id, couponRedemptions.userId))
      .orderBy(desc(couponRedemptions.createdAt))
      .limit(30),
  ]);
  const state = (c: (typeof rows)[number]) =>
    !c.active
      ? ("off" as const)
      : c.endsAt && c.endsAt.getTime() <= now
        ? ("ended" as const)
        : c.maxRedemptions !== null && c.redeemedCount >= c.maxRedemptions
          ? ("soldOut" as const)
          : c.startsAt && c.startsAt.getTime() > now
            ? ("scheduled" as const)
            : ("live" as const);
  return {
    ...paged(
      rows.map((c) => ({ ...c, state: state(c) })),
      page,
    ),
    recent,
  };
}

// ── 태그 ────────────────────────────────────────────────────────────────

// 단일 테이블(tags) 쿼리에서 쓰이므로 바깥 행을 테이블명으로 직접 가리킨다.
const tagUsage = sql<number>`(select count(*) from ${characterTags} ct where ct.tag_id = "tags"."id")::int`;

export async function adminTags(requestStatus: "pending" | "approved" | "rejected") {
  await connection();
  const pinnedName = pinnedTagOf(await getSetting("pinnedTag"));
  const [primary, popular, requests, pinnedRows] = await Promise.all([
    db
      .select({ id: tags.id, name: tags.name, sortOrder: tags.sortOrder, usage: tagUsage })
      .from(tags)
      .where(eq(tags.isPrimary, true))
      .orderBy(asc(tags.sortOrder), asc(tags.name)),
    db
      .select({ id: tags.id, name: tags.name, usage: tagUsage })
      .from(tags)
      .where(eq(tags.isPrimary, false))
      .orderBy(desc(tagUsage), asc(tags.name))
      .limit(40),
    db
      .select({
        id: tagRequests.id,
        name: tagRequests.name,
        reason: tagRequests.reason,
        status: tagRequests.status,
        createdAt: tagRequests.createdAt,
        reviewedAt: tagRequests.reviewedAt,
        userId: tagRequests.userId,
        userName: user.name,
        existing: sql<boolean>`exists(select 1 from ${tags} where lower(${tags.name}) = lower(${tagRequests.name}))`,
      })
      .from(tagRequests)
      .innerJoin(user, eq(user.id, tagRequests.userId))
      .where(eq(tagRequests.status, requestStatus))
      .orderBy(requestStatus === "pending" ? asc(tagRequests.createdAt) : desc(tagRequests.reviewedAt))
      .limit(100),
    pinnedName
      ? db.select({ name: tags.name, usage: tagUsage }).from(tags).where(eq(tags.name, pinnedName))
      : Promise.resolve([]),
  ]);
  // 고정한 뒤 태그가 지워졌으면 사용 0으로 보여 준다 (탭은 그대로 남아 빈 목록이 된다)
  const pinned = pinnedName ? (pinnedRows[0] ?? { name: pinnedName, usage: 0 }) : null;
  return { primary, popular, requests, pinned };
}

// ── 성인 인증 ───────────────────────────────────────────────────────────

export const REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const IDENTITY_FILTERS = ["all", "verified", "rejected", "failed"] as const;
export type IdentityFilter = (typeof IDENTITY_FILTERS)[number];

const IDENTITY_FILTER_STATUSES: Record<Exclude<IdentityFilter, "all">, string[]> = {
  verified: ["verified"],
  rejected: ["minor", "duplicate", "mismatch"],
  failed: ["failed", "cancelled", "expired", "requested"],
};

/** 휴대폰 본인확인 기록(최근순)과 성인 인증 현황 */
export async function adminIdentityVerifications(filter: IdentityFilter, page: number) {
  await connection();
  const where = filter === "all" ? undefined : inArray(identityVerifications.status, IDENTITY_FILTER_STATUSES[filter]);
  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: identityVerifications.id,
        userId: identityVerifications.userId,
        userName: user.name,
        userEmail: user.email,
        provider: identityVerifications.provider,
        purpose: identityVerifications.purpose,
        status: identityVerifications.status,
        createdAt: identityVerifications.createdAt,
        completedAt: identityVerifications.completedAt,
        adultValid: sql<boolean>`coalesce(${adultValidSql}, false)`,
        identityVerified: identityVerifiedSql,
      })
      .from(identityVerifications)
      .innerJoin(user, eq(user.id, identityVerifications.userId))
      .where(where)
      .orderBy(desc(identityVerifications.createdAt))
      .limit(ADMIN_PAGE_SIZE + 1)
      .offset(offsetOf(page)),
    db
      .select({
        valid: sql<number>`(count(*) filter (where ${adultValidSql}))::int`,
        expiring: sql<number>`(count(*) filter (where ${adultValidSql} and ${adultExpiresAtSql} <= now() + interval '30 days'))::int`,
        expired: sql<number>`(count(*) filter (where ${adultExpiresAtSql} <= now()))::int`,
        legacy: sql<number>`(count(*) filter (where ${user.adultVerified} and ${user.adultVerifiedAt} is null))::int`,
      })
      .from(user),
  ]);
  return { ...paged(rows, page), summary };
}

// ── 운영 설정 ───────────────────────────────────────────────────────────

/** 운영 설정을 바꾼 관리자 기록(admin_actions setting / 설정 키), 최근순. 지금은 성인 콘텐츠 수위만 남긴다. */
export async function adminSettingHistory(key: SettingKey, limit = 5) {
  await connection();
  return db
    .select({
      id: adminActions.id,
      action: adminActions.action,
      note: adminActions.note,
      adminName: user.name,
      createdAt: adminActions.createdAt,
    })
    .from(adminActions)
    .leftJoin(user, eq(user.id, adminActions.adminId))
    .where(and(eq(adminActions.targetType, "setting"), eq(adminActions.targetId, key)))
    .orderBy(desc(adminActions.createdAt))
    .limit(limit);
}

// ── 정산 ────────────────────────────────────────────────────────────────

export const PAYOUT_STATUSES = ["requested", "paid", "rejected"] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export async function adminPayouts(status: PayoutStatus, page: number) {
  await connection();
  const rows = await db
    .select({
      id: payoutRequests.id,
      userId: payoutRequests.userId,
      identityVerified: identityVerifiedSql,
      userName: user.name,
      userEmail: user.email,
      balance: user.stars,
      creatorGrade: user.creatorGrade,
      stars: payoutRequests.stars,
      withholding: payoutRequests.withholding,
      net: payoutRequests.net,
      status: payoutRequests.status,
      note: payoutRequests.note,
      adminNote: payoutRequests.adminNote,
      createdAt: payoutRequests.createdAt,
      processedAt: payoutRequests.processedAt,
    })
    .from(payoutRequests)
    // 탈퇴로 회원 연결이 끊긴 신청(userId null)도 지급·원천징수 기록으로 보여 준다.
    .leftJoin(user, eq(user.id, payoutRequests.userId))
    .where(eq(payoutRequests.status, status))
    .orderBy(status === "requested" ? asc(payoutRequests.createdAt) : desc(payoutRequests.processedAt))
    .limit(ADMIN_PAGE_SIZE + 1)
    .offset(offsetOf(page));
  return paged(rows, page);
}

// ── 주문 ────────────────────────────────────────────────────────────────

export const ORDER_STATUSES = ["all", "pending", "paid", "partial", "refund_requested", "refund_pending", "failed", "canceled"] as const;
export type OrderStatusFilter = (typeof ORDER_STATUSES)[number];
export const ORDER_PROVIDERS = ["all", "firstpay", "firstpay_test", "toss", "toss_test", "apple", "play", "mock"] as const;
export type OrderProviderFilter = (typeof ORDER_PROVIDERS)[number];

export async function adminOrders(opts: { q: string; status: OrderStatusFilter; provider: OrderProviderFilter; page: number }) {
  await connection();
  const refundPending = sql<boolean>`exists(select 1 from ${orderRefunds} where ${orderRefunds.orderId} = ${orders.id} and ${orderRefunds.status} = 'pending')`;
  // 회원이 앱에서 환불을 신청해 처리를 기다리는 주문
  const refundRequested = sql<boolean>`exists(select 1 from ${refundRequests} where ${refundRequests.orderId} = ${orders.id} and ${refundRequests.status} = 'requested')`;
  const statusFilters = {
    all: undefined,
    partial: and(eq(orders.status, "paid"), gt(orders.refundedAmount, 0)),
    paid: and(eq(orders.status, "paid"), eq(orders.refundedAmount, 0)),
    refund_requested: refundRequested,
    refund_pending: refundPending,
    pending: eq(orders.status, "pending"),
    failed: eq(orders.status, "failed"),
    canceled: eq(orders.status, "canceled"),
  };
  const conditions: (SQL | undefined)[] = [
    statusFilters[opts.status],
    opts.provider === "all" ? undefined : eq(orders.provider, opts.provider),
  ];
  if (opts.q) {
    const p = likePattern(opts.q);
    conditions.push(or(eq(orders.id, opts.q), eq(orders.userId, opts.q), ilike(user.email, p), ilike(user.name, p)));
  }
  const where = and(...conditions);
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: orders.id,
        userId: orders.userId,
        userName: user.name,
        userEmail: user.email,
        kind: orders.kind,
        productId: orders.productId,
        orderName: orders.orderName,
        amount: orders.amount,
        refundedAmount: orders.refundedAmount,
        refundPending,
        refundRequested,
        status: orders.status,
        provider: orders.provider,
        method: orders.method,
        failReason: orders.failReason,
        auto: orders.auto,
        paidAt: orders.paidAt,
        createdAt: orders.createdAt,
      })
      .from(orders)
      // 탈퇴한 사용자의 주문(user_id null)도 보관 기록으로 보여 준다.
      .leftJoin(user, eq(user.id, orders.userId))
      .where(where)
      .orderBy(desc(orders.createdAt))
      .limit(ADMIN_PAGE_SIZE + 1)
      .offset(offsetOf(opts.page)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        paidAmount: sql<number>`coalesce(sum(${orders.amount} - ${orders.refundedAmount}) filter (where ${orders.status} = 'paid' and ${inArray(orders.provider, [...REAL_ORDER_PROVIDERS])}), 0)::bigint`.mapWith(Number),
        paidCount: sql<number>`count(*) filter (where ${orders.status} = 'paid' and ${inArray(orders.provider, [...REAL_ORDER_PROVIDERS])})::int`,
      })
      .from(orders)
      .leftJoin(user, eq(user.id, orders.userId))
      .where(where),
  ]);
  return { ...paged(rows, opts.page), totals: totals[0] ?? { count: 0, paidAmount: 0, paidCount: 0 } };
}

/** 회원이 앱에서 낸 환불 신청 중 처리 대기(오래된 것부터). 받은 날부터 3영업일 안에 환불한다 */
export async function adminRefundQueue(limit = 50) {
  await connection();
  const rows = await db
    .select({
      id: refundRequests.id,
      orderId: refundRequests.orderId,
      crowns: refundRequests.crowns,
      reason: refundRequests.reason,
      quotedAmount: refundRequests.quotedAmount,
      quotedFee: refundRequests.quotedFee,
      createdAt: refundRequests.createdAt,
      orderName: orders.orderName,
      kind: orders.kind,
      amount: orders.amount,
      userId: orders.userId,
      userName: user.name,
      userEmail: user.email,
    })
    .from(refundRequests)
    .innerJoin(orders, eq(orders.id, refundRequests.orderId))
    .leftJoin(user, eq(user.id, orders.userId))
    .where(eq(refundRequests.status, "requested"))
    .orderBy(asc(refundRequests.createdAt))
    .limit(limit);
  const now = Date.now();
  return rows.map((r) => {
    const due = refundDueAt(r.createdAt);
    return { ...r, due, overdue: +due < now };
  });
}

// ── 답변 평가 ───────────────────────────────────────────────────────────

export const FEEDBACK_PERIODS = ["7", "30", "all"] as const;
export type FeedbackPeriod = (typeof FEEDBACK_PERIODS)[number];

export async function adminFeedback(opts: { period: FeedbackPeriod; model: string; page: number }) {
  await connection();
  const since = opts.period === "all" ? null : kstStart(shiftDay(kstDay(), -(Number(opts.period) - 1)));
  const inPeriod = since ? gte(messageFeedback.createdAt, since) : undefined;
  const modelFilter = opts.model ? eq(messageFeedback.modelId, opts.model) : undefined;

  const [byModel, reasons, recent, modelNames] = await Promise.all([
    db
      .select({
        modelId: messageFeedback.modelId,
        likes: sql<number>`count(*) filter (where ${messageFeedback.rating} = 'like')::int`,
        dislikes: sql<number>`count(*) filter (where ${messageFeedback.rating} = 'dislike')::int`,
      })
      .from(messageFeedback)
      .where(inPeriod)
      .groupBy(messageFeedback.modelId)
      .orderBy(desc(sql`count(*)`)),
    db
      .select({ reason: messageFeedback.reason, count: sql<number>`count(*)::int` })
      .from(messageFeedback)
      .where(and(inPeriod, modelFilter, eq(messageFeedback.rating, "dislike")))
      .groupBy(messageFeedback.reason)
      .orderBy(desc(sql`count(*)`)),
    db
      .select({
        messageId: messageFeedback.messageId,
        modelId: messageFeedback.modelId,
        reason: messageFeedback.reason,
        detail: messageFeedback.detail,
        createdAt: messageFeedback.createdAt,
        userId: messageFeedback.userId,
        userName: user.name,
        excerpt: sql<string>`left(${messages.content}, 240)`,
        roomId: messages.roomId,
        characterId: chatRooms.characterId,
        characterName: characters.name,
      })
      .from(messageFeedback)
      .innerJoin(messages, eq(messages.id, messageFeedback.messageId))
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .innerJoin(characters, eq(characters.id, chatRooms.characterId))
      .innerJoin(user, eq(user.id, messageFeedback.userId))
      .where(and(inPeriod, modelFilter, eq(messageFeedback.rating, "dislike")))
      .orderBy(desc(messageFeedback.createdAt))
      .limit(ADMIN_PAGE_SIZE + 1)
      .offset(offsetOf(opts.page)),
    db.select({ id: aiModels.id, name: aiModels.name }).from(aiModels),
  ]);
  const names = new Map(modelNames.map((m) => [m.id, m.name]));
  const modelName = (id: string | null) => (id ? (names.get(id) ?? id) : "(모델 기록 없음)");
  return {
    byModel: byModel.map((m) => ({ ...m, modelId: m.modelId ?? "", name: modelName(m.modelId) })),
    reasons,
    recent: paged(
      recent.map((r) => ({ ...r, modelName: modelName(r.modelId) })),
      opts.page,
    ),
  };
}

// ── AI 원가 ─────────────────────────────────────────────────────────────

export const COST_PERIODS = ["1", "7", "30", "all"] as const;
export type CostPeriod = (typeof COST_PERIODS)[number];

/** ai_usage 합계 (큰 합계도 넘치지 않도록 float8로 받는다) */
const usageSums = {
  calls: sql<number>`count(*)::int`,
  failed: sql<number>`count(*) filter (where not ${aiUsage.ok})::int`,
  unpriced: sql<number>`count(*) filter (where ${aiUsage.usdCost} is null)::int`,
  usd: sql<number>`coalesce(sum(${aiUsage.usdCost}), 0)::float8`,
  failedUsd: sql<number>`coalesce(sum(${aiUsage.usdCost}) filter (where not ${aiUsage.ok}), 0)::float8`,
  charged: sql<number>`coalesce(sum(${aiUsage.chargedDrips}), 0)::float8`,
  paid: sql<number>`coalesce(sum(${aiUsage.paidDrips}), 0)::float8`,
  promptTokens: sql<number>`coalesce(sum(${aiUsage.promptTokens}), 0)::float8`,
  cachedReadTokens: sql<number>`coalesce(sum(${aiUsage.cachedReadTokens}), 0)::float8`,
  cacheWriteTokens: sql<number>`coalesce(sum(${aiUsage.cacheWriteTokens}), 0)::float8`,
  completionTokens: sql<number>`coalesce(sum(${aiUsage.completionTokens}), 0)::float8`,
  units: sql<number>`coalesce(sum(${aiUsage.units}), 0)::float8`,
};

export type UsageSums = { [K in keyof typeof usageSums]: number };

/** 기간 안의 Venice 호출 원가와 차감 드립: 전체·용도별·모델별·일별(최근 31일) */
export async function adminAiCosts(opts: { period: CostPeriod }) {
  await connection();
  const since = opts.period === "all" ? null : kstStart(shiftDay(kstDay(), -(Number(opts.period) - 1)));
  const inPeriod = since ? gte(aiUsage.createdAt, since) : undefined;
  const day = sql<string>`to_char(${aiUsage.createdAt} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`;

  const [[totals], [tests], byKind, byModel, daily, [prices], textNames, imageNames] = await Promise.all([
    db.select(usageSums).from(aiUsage).where(inPeriod),
    db.select({ ...usageSums, works: sql<number>`count(distinct ${aiUsage.characterId})::int` }).from(aiUsage).where(and(inPeriod, eq(aiUsage.adminTest, true))),
    db
      .select({ kind: aiUsage.kind, ...usageSums })
      .from(aiUsage)
      .where(inPeriod)
      .groupBy(aiUsage.kind)
      .orderBy(desc(usageSums.usd)),
    db
      .select({ modelId: aiUsage.modelId, kinds: sql<string[]>`array_agg(distinct ${aiUsage.kind})`, ...usageSums })
      .from(aiUsage)
      .where(inPeriod)
      .groupBy(aiUsage.modelId)
      .orderBy(desc(usageSums.usd)),
    db.select({ day, ...usageSums }).from(aiUsage).where(inPeriod).groupBy(day).orderBy(desc(day)).limit(31),
    db.select({ count: sql<number>`count(*)::int`, syncedAt: sql<string | null>`max(${venicePrices.updatedAt})` }).from(venicePrices),
    db.select({ id: aiModels.id, name: aiModels.name }).from(aiModels),
    db.select({ id: imageModels.id, name: imageModels.name }).from(imageModels),
  ]);
  const names = new Map([...textNames, ...imageNames].map((m) => [m.id, m.name]));
  return {
    totals, tests,
    byKind,
    byModel: byModel.map((m) => ({ ...m, name: names.get(m.modelId) ?? m.modelId })),
    daily,
    prices: { count: prices?.count ?? 0, syncedAt: prices?.syncedAt ? new Date(prices.syncedAt) : null },
  };
}

/** 최근 일괄 지급 기록 (lib/actions/admin-users.ts grantPointsBulk가 남긴 admin_actions) */
export async function adminBulkGrants() {
  await connection();
  return db
    .select({ id: adminActions.id, note: adminActions.note, createdAt: adminActions.createdAt, adminName: user.name })
    .from(adminActions)
    .leftJoin(user, eq(user.id, adminActions.adminId))
    .where(and(eq(adminActions.targetType, "user"), eq(adminActions.action, "bulk_grant")))
    .orderBy(desc(adminActions.createdAt))
    .limit(20);
}
