import "server-only";
import { and, count, desc, eq, gt, gte, isNotNull, isNull, like, lt, lte, ne, or, sql } from "drizzle-orm";
import { connection } from "next/server";
import { customAlphabet } from "nanoid";
import { db } from "@/db";
import {
  autoRecharges,
  checkIns,
  orders,
  pointHistoryCorrections,
  pointTransactions,
  referrals,
  refundRequests,
  spins,
  user,
  userPasses,
} from "@/db/schema";
import { getActiveBillingCard } from "@/lib/billing-cards";
import { clubCheckinBonus, welcomeBackMultiplier } from "@/lib/club";
import { freeReplies } from "@/lib/free-replies";
import { mailEnabled } from "@/lib/mail";
import { isSuspended } from "@/lib/moderation";
import { findPassProduct, hasActivePass, PASS_KIND_INFO, type PassKind } from "@/lib/passes";
import { listPaidLots, paidBreakdown, summarizePaidLots } from "@/lib/paid-crowns";
import { getWallet, kstDay, shiftDay } from "@/lib/points";
import { attendanceStamp, checkinRewardFor, nextAttendanceBonus } from "@/lib/rewards-config";
import type { CurrentUser } from "@/lib/session";
import { attendanceRules, rewardSettings } from "@/lib/settings";
import { REFERRAL_ENTRY_DAYS } from "@/components/store/referral-cookie";

/*
 * 상점·리워드 화면 조회. 화면에서 부르는 함수는 시작부에서 connection()을 호출한다.
 * 출석 보상·연속 일수 계산은 서버 액션과 같은 함수를 쓴다.
 */

const DAY_MS = 86_400_000;

// ── 지갑 ──────────────────────────────────────────────────────────────

export async function getWalletSummary(userId: string) {
  await connection();
  const walletPromise = getWallet(userId);
  const paidPromise = listPaidLots(userId);
  const [row] = await db.select({ points: user.points, stars: user.stars }).from(user).where(eq(user.id, userId));
  const wallet = await walletPromise;
  return { ...wallet, total: row?.points ?? 0, stars: row?.stars ?? 0, paidValidity: summarizePaidLots(await paidPromise) };
}

/** 충전 크라운의 유효기간(충전 건마다)과 요약. 환불 신청 기간이 끝난 만료분은 빼고 돌려준다 */
export async function getPaidValidity(userId: string) {
  await connection();
  return paidBreakdown(userId);
}

// ── 출석 ──────────────────────────────────────────────────────────────

/**
 * 최근 출석일(내림차순)로 연속 일수를 센다.
 * 오늘 출석했으면 오늘까지, 아니면 어제까지 이어진 일수.
 */
export async function loadStreak(userId: string, today = kstDay()) {
  const rows = await db
    .select({ day: checkIns.day })
    .from(checkIns)
    .where(and(eq(checkIns.userId, userId), gte(checkIns.day, shiftDay(today, -400))))
    .orderBy(desc(checkIns.day));
  const days = rows.map((r) => r.day);
  const checkedToday = days[0] === today;
  let expected = checkedToday ? today : shiftDay(today, -1);
  let streak = 0;
  for (const day of days) {
    if (day !== expected) break;
    streak += 1;
    expected = shiftDay(expected, -1);
  }
  return { checkedToday, streak, days };
}

/** from부터 to까지(KST, 양쪽 포함) 출석한 날 수. 누적 출석 도장은 이 수로 센다 */
export async function attendedDays(userId: string, from: string, to: string) {
  const [row] = await db
    .select({ days: count() })
    .from(checkIns)
    .where(and(eq(checkIns.userId, userId), gte(checkIns.day, from), lte(checkIns.day, to)));
  return row?.days ?? 0;
}

export async function getCheckinStatus(userId: string) {
  await connection();
  return checkinStatus(userId);
}

/** 오늘의 출석 현황. 앱 API(lib/mobile/attendance.ts)도 같은 값을 쓴다 */
export async function checkinStatus(userId: string) {
  const today = kstDay();
  const rules = await attendanceRules(today);
  const [{ checkedToday, streak, days }, plus, [todayRow], stamped, [me]] = await Promise.all([
    loadStreak(userId, today),
    hasActivePass(userId, "checkin_plus"),
    db
      .select({ reward: checkIns.reward, plus: checkIns.plus })
      .from(checkIns)
      .where(and(eq(checkIns.userId, userId), eq(checkIns.day, today))),
    rules.stamps ? attendedDays(userId, rules.stamps.from, today) : 0,
    db.select({ tier: user.clubTier, welcomeBackUntil: user.welcomeBackUntil, verified: user.emailVerified }).from(user).where(eq(user.id, userId)),
  ]);
  const attended = new Set(days);
  const board = Array.from({ length: 30 }, (_, i) => {
    const day = shiftDay(today, i - 29);
    return { day, attended: attended.has(day), today: day === today };
  });
  // 오늘 받을(또는 받은) 보상. 아직 안 했다면 오늘 출석하면 도장이 하나 는다.
  const bonuses = rules.stamps?.bonuses ?? [];
  const todayStamp = rules.stamps ? attendanceStamp(checkedToday ? stamped : stamped + 1) : 0;
  const canAttend = !mailEnabled() || !!me?.verified;
  const free = await freeReplies(userId, today, rules.free, checkedToday || (rules.byChat && canAttend));
  const preview = checkinRewardFor(todayStamp, plus, bonuses, {
    club: clubCheckinBonus(me?.tier ?? "knight"),
    welcomeMultiplier: welcomeBackMultiplier(me?.welcomeBackUntil ?? null),
  });
  return {
    today,
    checkedToday,
    streak,
    /** 28칸 도장판: 지금까지 찍은 칸 수(오늘 찍을 칸은 빼고 센다)와 칸별 보너스. 운영하지 않으면 null */
    stamps: rules.stamps ? { filled: checkedToday ? todayStamp : todayStamp - 1, bonuses } : null,
    /** 그날 첫 대화를 출석으로 인정한다 */
    byChat: rules.byChat && canAttend,
    /** 출석할 수 있는 계정이다 (메일을 보낼 수 있는 환경에서는 이메일 인증이 필요하다) */
    canAttend,
    free,
    plus,
    preview,
    // 이미 받은 보상은 지급 기록 그대로 보여 준다(그 뒤 관리자가 누적 보너스 설정을 바꿔도 내역이 어긋나지 않게).
    receivedToday: todayRow ? { total: todayRow.reward, plus: todayRow.plus } : null,
    next: nextAttendanceBonus(todayStamp, bonuses),
    board,
  };
}

/**
 * 홈·마이에서 한 번에 받는 출석: 오늘 받을 크라운. 이미 출석했거나 받을 수 없는 계정이면 null.
 * 받을 수 있는 조건은 서버 액션(lib/actions/rewards.ts checkIn)과 같다.
 */
export async function todayReward(viewer: Pick<CurrentUser, "id" | "emailVerified" | "suspendedUntil">) {
  if (isSuspended(viewer) || (mailEnabled() && !viewer.emailVerified)) return null;
  await connection();
  const [done] = await db.select({ day: checkIns.day }).from(checkIns)
    .where(and(eq(checkIns.userId, viewer.id), eq(checkIns.day, kstDay())));
  return done ? null : (await checkinStatus(viewer.id)).preview.total;
}

// ── 룰렛 ──────────────────────────────────────────────────────────────

/** 오늘 룰렛 결과와 운영 중인 칸(꺼져 있으면 null) */
export async function getSpinStatus(userId: string) {
  await connection();
  const [[row], { roulette }] = await Promise.all([
    db
      .select({ reward: spins.reward })
      .from(spins)
      .where(and(eq(spins.userId, userId), eq(spins.day, kstDay()))),
    rewardSettings(),
  ]);
  return { spunToday: Boolean(row), reward: row?.reward ?? null, slots: roulette };
}

// ── 친구 초대 ─────────────────────────────────────────────────────────

const referralAlphabet = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 8);

/** 내 추천 코드. 없으면 8자리 대문자 코드를 만들어 저장한다(충돌 시 다시 만든다). */
export async function ensureReferralCode(userId: string) {
  const [row] = await db.select({ code: user.referralCode }).from(user).where(eq(user.id, userId));
  if (row?.code) return row.code;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = referralAlphabet();
    try {
      const [updated] = await db
        .update(user)
        .set({ referralCode: code })
        .where(and(eq(user.id, userId), isNull(user.referralCode)))
        .returning({ code: user.referralCode });
      if (updated?.code) return updated.code;
      // 동시에 다른 요청이 먼저 만들었다.
      const [again] = await db.select({ code: user.referralCode }).from(user).where(eq(user.id, userId));
      if (again?.code) return again.code;
    } catch {
      // 고유 제약 충돌: 다른 코드로 다시 시도
    }
  }
  throw new Error("추천 코드를 만들지 못했습니다");
}

export async function getReferralInfo(userId: string) {
  await connection();
  const code = await ensureReferralCode(userId);
  const [[me], [mine], [stats]] = await Promise.all([
    db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, userId)),
    db
      .select({ referrerName: user.name, createdAt: referrals.createdAt, rewardedAt: referrals.rewardedAt })
      .from(referrals)
      .innerJoin(user, eq(user.id, referrals.referrerId))
      .where(eq(referrals.refereeId, userId)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        waiting: sql<number>`(count(*) filter (where ${referrals.rewardedAt} is null))::int`,
      })
      .from(referrals)
      .where(eq(referrals.referrerId, userId)),
  ]);
  // 받은 보상은 거래 원장에서 센다(2026-11 전 2,000씩·지금 1,000씩, 30일 한도로 못 받은 초대도 있다). 추천한 쪽 설명은 '…님 초대 성공'이다.
  const [earned] = await db
    .select({ value: sql<number>`coalesce(sum(${pointTransactions.amount}), 0)::int` })
    .from(pointTransactions)
    .where(and(eq(pointTransactions.userId, userId), eq(pointTransactions.type, "referral"), like(pointTransactions.description, "%초대 성공")));
  const deadline = new Date((me?.createdAt ?? new Date()).getTime() + REFERRAL_ENTRY_DAYS * DAY_MS);
  return {
    code,
    referredBy: mine ? { name: mine.referrerName, at: mine.createdAt, rewarded: Boolean(mine.rewardedAt) } : null,
    deadline,
    canEnter: !mine && deadline > new Date(),
    invited: stats?.count ?? 0,
    /** 코드를 등록했지만 아직 첫 결제를 하지 않은 친구 */
    waiting: stats?.waiting ?? 0,
    earned: earned?.value ?? 0,
  };
}

/** 초대 링크 화면: 코드 주인 */
export async function findReferrer(code: string) {
  await connection();
  const [row] = await db
    .select({ id: user.id, name: user.name, image: user.image })
    .from(user)
    .where(eq(user.referralCode, code.toUpperCase()));
  return row ?? null;
}

// ── 이용권 ────────────────────────────────────────────────────────────

export type OwnedPass = {
  kind: PassKind;
  label: string;
  /** 지금 쓰고 있는 이용권 (remainingMs: 조회 시점 기준 남은 시간) */
  current: { productName: string; startsAt: Date; expiresAt: Date; remainingMs: number } | null;
  /** 이어서 시작될 이용권 (가장 이른 것) */
  queued: { productName: string; startsAt: Date; expiresAt: Date }[];
  /** 같은 종류를 모두 쓰면 끝나는 시각 */
  endsAt: Date;
};

export async function getOwnedPasses(userId: string): Promise<OwnedPass[]> {
  await connection();
  const now = new Date();
  const rows = await db
    .select()
    .from(userPasses)
    .where(and(eq(userPasses.userId, userId), gt(userPasses.expiresAt, now), isNull(userPasses.canceledAt), eq(userPasses.refundHeld, false)))
    .orderBy(userPasses.startsAt);
  const byKind = new Map<PassKind, OwnedPass>();
  for (const row of rows) {
    const kind = row.kind as PassKind;
    if (!(kind in PASS_KIND_INFO)) continue;
    const entry = byKind.get(kind) ?? { kind, label: PASS_KIND_INFO[kind].label, current: null, queued: [], endsAt: row.expiresAt };
    const item = { productName: findPassProduct(row.productId)?.name ?? PASS_KIND_INFO[kind].label, startsAt: row.startsAt, expiresAt: row.expiresAt };
    if (row.startsAt <= now && !entry.current) entry.current = { ...item, remainingMs: row.expiresAt.getTime() - now.getTime() };
    else entry.queued.push(item);
    if (row.expiresAt > entry.endsAt) entry.endsAt = row.expiresAt;
    byKind.set(kind, entry);
  }
  return [...byKind.values()];
}

export type PassState = "active" | "queued" | "expired" | "canceled" | "refund_held";

export type PassHistoryItem = {
  id: string;
  name: string;
  kind: string;
  startsAt: Date;
  expiresAt: Date;
  createdAt: Date;
  /** 결제 금액(원). 운영 지급 등 주문이 없으면 null */
  price: number | null;
  method: string | null;
  state: PassState;
};

export async function getPassHistory(userId: string, limit = 30): Promise<PassHistoryItem[]> {
  await connection();
  const rows = await db
    .select({
      id: userPasses.id,
      productId: userPasses.productId,
      kind: userPasses.kind,
      startsAt: userPasses.startsAt,
      expiresAt: userPasses.expiresAt,
      canceledAt: userPasses.canceledAt,
      refundHeld: userPasses.refundHeld,
      createdAt: userPasses.createdAt,
      price: orders.amount,
      method: orders.method,
    })
    .from(userPasses)
    .leftJoin(orders, eq(orders.id, userPasses.orderId))
    .where(eq(userPasses.userId, userId))
    .orderBy(desc(userPasses.createdAt))
    .limit(limit);
  const now = new Date();
  return rows.map((r) => ({
    id: r.id,
    name: findPassProduct(r.productId)?.name ?? r.productId,
    kind: r.kind,
    startsAt: r.startsAt,
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
    price: r.price,
    method: r.method,
    state: r.canceledAt ? "canceled" : r.refundHeld ? "refund_held" : r.expiresAt <= now ? "expired" : r.startsAt > now ? "queued" : "active",
  }));
}

// ── 결제 ──────────────────────────────────────────────────────────────

/** 이 시간이 지나도 대기 중인 주문은 결제창을 닫고 떠난 것으로 본다 */
const PENDING_STALE_MS = 30 * 60_000;

export async function getOrders(userId: string, limit = 30) {
  await connection();
  const rows = await db
    .select({
      id: orders.id,
      kind: orders.kind,
      orderName: orders.orderName,
      amount: orders.amount,
      refundedAmount: orders.refundedAmount,
      status: orders.status,
      provider: orders.provider,
      method: orders.method,
      auto: orders.auto,
      failReason: orders.failReason,
      confirming: sql<boolean>`${orders.paymentKey} is not null`,
      paidAt: orders.paidAt,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt))
    .limit(limit);
  // 앱에서 낸 환불 신청: 주문마다 가장 최근 것 하나를 붙인다(접수·반려 상태를 결제 내역에 보여 준다).
  const requests = await db
    .select({
      id: refundRequests.id,
      orderId: refundRequests.orderId,
      status: refundRequests.status,
      quotedAmount: refundRequests.quotedAmount,
      reply: refundRequests.reply,
      createdAt: refundRequests.createdAt,
    })
    .from(refundRequests)
    .where(eq(refundRequests.userId, userId))
    .orderBy(desc(refundRequests.createdAt))
    .limit(200);
  const latest = new Map<string, (typeof requests)[number]>();
  for (const request of requests) if (!latest.has(request.orderId)) latest.set(request.orderId, request);
  const now = Date.now();
  return rows.map((r) => ({
    ...r,
    stale: r.status === "pending" && r.provider !== "apple" && r.provider !== "play" && !((r.provider === "toss" || r.provider === "toss_test") && r.confirming) && now - r.createdAt.getTime() > PENDING_STALE_MS,
    refundRequest: latest.get(r.id) ?? null,
  }));
}

export async function getOrder(userId: string, orderId: string) {
  await connection();
  const [row] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  return row ?? null;
}

export async function getAutoRecharge(userId: string) {
  await connection();
  const [row] = await db.select().from(autoRecharges).where(eq(autoRecharges.userId, userId));
  return row ?? null;
}

export type BillingCardSummary = { issuer: string; cardNo: string; checkCard: boolean; registeredAt: Date };

/** 자동 충전 카드 표시 정보. 빌키는 화면으로 보내지 않는다 */
export async function getBillingCardSummary(userId: string): Promise<BillingCardSummary | null> {
  await connection();
  const card = await getActiveBillingCard(userId);
  if (!card) return null;
  return { issuer: card.issuer ?? "카드", cardNo: card.cardNo ?? "", checkCard: card.checkCard, registeredAt: card.registeredAt ?? card.updatedAt };
}

// ── 드립 내역 ─────────────────────────────────────────────────────────

export const HISTORY_FILTERS = ["all", "earn", "use", "expire"] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];
export const HISTORY_PAGE_SIZE = 30;

export type HistoryCursor = { createdAt: string; id: string };

export async function listPointHistory(
  userId: string,
  opts: { filter?: HistoryFilter; cursor?: HistoryCursor | null; limit?: number } = {},
) {
  await connection();
  const limit = opts.limit ?? HISTORY_PAGE_SIZE;
  const filter = opts.filter ?? "all";
  const t = pointTransactions;
  const rows = await db
    .select({
      id: t.id,
      type: t.type,
      description: t.description,
      amount: t.amount,
      bonusAmount: t.bonusAmount,
      balanceAfter: sql<number>`coalesce(${pointHistoryCorrections.displayBalanceAfter}, ${t.balanceAfter})`,
      createdAt: t.createdAt,
    })
    .from(t)
    .leftJoin(pointHistoryCorrections, eq(pointHistoryCorrections.transactionId, t.id))
    .where(
      and(
        eq(t.userId, userId),
        or(isNull(pointHistoryCorrections.transactionId), isNotNull(pointHistoryCorrections.displayBalanceAfter)),
        filter === "earn" ? gt(t.amount, 0) : undefined,
        filter === "use" ? and(lt(t.amount, 0), ne(t.type, "expire")) : undefined,
        filter === "expire" ? eq(t.type, "expire") : undefined,
        opts.cursor ? sql`(${t.createdAt}, ${t.id}) < (${opts.cursor.createdAt}::timestamptz, ${opts.cursor.id}::uuid)` : undefined,
      ),
    )
    .orderBy(desc(t.createdAt), desc(t.id))
    .limit(limit + 1);
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor = rows.length > limit && last ? { createdAt: last.createdAt.toISOString(), id: last.id } : null;
  return { items, nextCursor };
}
