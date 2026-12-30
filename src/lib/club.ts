import { ordinaryRoom } from "@/lib/chat/room-mode";
import "server-only";
import { and, desc, eq, gte, isNotNull, isNull, lt, ne, inArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { chatRooms, characters, clubRewards, orders, rateLimits, user } from "@/db/schema";
import { APP_NAME, BONUS_TOTAL_CAP, POINT_NAME } from "@/lib/config";
import {
  atLeast,
  CLUB_BONUS_DAYS,
  CLUB_TIERS,
  CLUB_WINDOW_DAYS,
  INVITE_ONLY_TIER,
  PAYBACK_WEEK_MIN_TIER,
  PAYBACK_WEEK_MULTIPLIER,
  tierForAmount,
  tierIndex,
  tierInfo,
  type ClubTierId,
} from "@/lib/club-tiers";
import { withJosa } from "@/lib/josa";
import { countsAsRealPayment, REAL_ORDER_PROVIDERS } from "@/lib/payment-types";
import { sendMail } from "@/lib/mail";
import { notify } from "@/lib/notifications";
import { grantPoints, kstDay, shiftDay } from "@/lib/points";
import { rateLimit, releaseRateLimit } from "@/lib/rate-limit";
import { claimMonthlyRun, getSettings, MONTHLY_RUN_DAYS } from "@/lib/settings";

/*
 * 아른 클럽(정책안 v2.8 2.4~2.7) 지급·심사. 등급표는 lib/club-tiers.ts.
 * - 등급: 최근 90일 실결제액(토스 심사·퍼스트페이 개발계 제외, 모의 결제는 개발 환경만, 환불·취소 주문 제외). 결제하면 바로 오른다(refreshClubTier).
 * - 월 1회 심사(매월 1일): 기준에 못 미치면 1개월 유예, 다음 심사에서도 못 미치면 한 단계씩 내려간다. 대공은 초청제라 심사하지 않는다.
 * - 보상은 모두 보너스 드립이고 club_rewards key로 한 번만 준다(승급 축하·월간 페이백·생일·웰컴백).
 * - 이벤트: 페이백 위크(E2, 자작 이상 그 기간 결제분 페이백 2배, 결제 1건 보너스 합산 25% 이하), 웰컴백(E6), 기념일(E8).
 */

const DAY_MS = 86_400_000;

/** 실결제 주문 조건 (lib/payments.ts countsAsRealPayment와 같은 기준) */
export function realPaidOrder(): SQL {
  const real = [...REAL_ORDER_PROVIDERS, "mock"].filter(countsAsRealPayment);
  return and(eq(orders.status, "paid"), inArray(orders.provider, real))!;
}

/** since 이후 실결제 합계(원) */
export async function paidAmountSince(userId: string, since: Date) {
  const [row] = await db
    .select({ value: sql<number>`coalesce(sum(${orders.amount} - ${orders.refundedAmount}), 0)::int` })
    .from(orders)
    .where(and(eq(orders.userId, userId), realPaidOrder(), gte(orders.paidAt, since)));
  return row?.value ?? 0;
}

/** 한 번만 주는 보상. 이미 준 key면 false */
async function giveOnce(userId: string, key: string, amount: number, description: string, expiresInDays: number | null = CLUB_BONUS_DAYS) {
  return db.transaction(async (tx) => {
    const inserted = await tx.insert(clubRewards).values({ userId, key, amount }).onConflictDoNothing().returning({ key: clubRewards.key });
    if (!inserted.length) return false;
    if (amount > 0) await grantPoints(userId, amount, "event", description, { kind: "bonus", expiresInDays }, tx);
    return true;
  });
}

/** fromBest(역대 최고) 위로 toTier까지 처음 닿은 등급마다 승급 축하를 한 번씩 준다(결제 승급·운영자 지정 공용) */
export async function grantPromotionRewards(userId: string, fromBest: string, toTier: string) {
  for (const t of CLUB_TIERS.slice(tierIndex(fromBest) + 1, tierIndex(toTier) + 1)) {
    if (t.promotion > 0) await giveOnce(userId, `promotion:${t.id}`, t.promotion, `아른 클럽 ${t.label} 승급 축하`);
  }
}

/**
 * 결제 뒤 등급을 다시 본다. 오르기만 하고(내림은 월간 심사), 처음 닿은 등급마다 승급 축하 보상을 한 번 준다.
 * 초청제인 대공은 결제로 오르지 않고, 대공이면 그대로 둔다.
 */
export async function refreshClubTier(userId: string, now = new Date()) {
  const [me] = await db.select({ tier: user.clubTier, best: user.clubBestTier }).from(user).where(eq(user.id, userId));
  if (!me || me.tier === INVITE_ONLY_TIER) return me?.tier ?? "knight";
  const amount = await paidAmountSince(userId, new Date(now.getTime() - CLUB_WINDOW_DAYS * DAY_MS));
  const computed = tierForAmount(amount);
  if (tierIndex(computed) <= tierIndex(me.tier)) {
    if (tierIndex(computed) >= tierIndex(me.tier)) await db.update(user).set({ clubGrace: false }).where(eq(user.id, userId));
    return me.tier;
  }
  const best = tierIndex(computed) > tierIndex(me.best) ? computed : me.best;
  await db.update(user).set({ clubTier: computed, clubBestTier: best, clubGrace: false }).where(eq(user.id, userId));
  await grantPromotionRewards(userId, me.best, computed);
  const info = tierInfo(computed);
  await notify(userId, {
    type: "reward",
    title: `아른 클럽 ${info.label} 등급이 되었어요`,
    body: info.promotion > 0 ? `승급 축하 보너스 ${info.promotion.toLocaleString()}${POINT_NAME}을 드렸어요.` : "마이페이지에서 등급 혜택을 확인해 보세요.",
    href: "/me/club",
  });
  return computed;
}

/**
 * 매월 1일 심사·페이백. 일일 cron이 부르고, 1일 실행이 실패하면 3일까지 다시 맡는다(MONTHLY_RUN_DAYS).
 * 1) 심사: 기준 미달이면 유예, 이미 유예 중이면 한 단계 내린다. '이 달 심사함' 표시(clubCheckedMonth)와 등급 변경을 한 트랜잭션으로 묶어
 *    중간에 실패하면 모두 되돌아가 다시 심사한다(유예·하향을 두 번 하지 않는다). 알림은 커밋 뒤 보낸다.
 * 2) 지난달 실결제분 월간 페이백(심사 뒤 등급 기준). 사람마다 club_rewards key로 한 번만 주므로 1~3일 실행마다 빠진 사람만 채운다.
 */
export async function checkClubMonthly(now = new Date()) {
  const today = kstDay(now);
  if (Number(today.slice(8)) > MONTHLY_RUN_DAYS) return null;
  const month = today.slice(0, 7);
  const { clubCheckedMonth } = await getSettings(["clubCheckedMonth"]);
  let review: { checked: number; lowered: number } | null = null;
  if (clubCheckedMonth !== month) {
    const members = await db
      .select({ id: user.id, tier: user.clubTier, grace: user.clubGrace })
      .from(user)
      .where(and(ne(user.clubTier, "knight"), ne(user.clubTier, INVITE_ONLY_TIER)));
    const since = new Date(now.getTime() - CLUB_WINDOW_DAYS * DAY_MS);
    const computed = new Map<string, ClubTierId>();
    for (const m of members) computed.set(m.id, tierForAmount(await paidAmountSince(m.id, since)));
    const graced: { id: string; tier: string }[] = [];
    let lowered = 0;
    const claimed = await db.transaction(async (tx) => {
      if (!(await claimMonthlyRun("clubCheckedMonth", month, tx))) return false;
      for (const m of members) {
        const c = computed.get(m.id) ?? "knight";
        if (tierIndex(c) >= tierIndex(m.tier)) {
          if (m.grace) await tx.update(user).set({ clubGrace: false }).where(eq(user.id, m.id));
          continue;
        }
        if (!m.grace) {
          await tx.update(user).set({ clubGrace: true }).where(eq(user.id, m.id));
          graced.push(m);
          continue;
        }
        const down = CLUB_TIERS[tierIndex(m.tier) - 1].id;
        await tx.update(user).set({ clubTier: down, clubGrace: tierIndex(c) < tierIndex(down) }).where(eq(user.id, m.id));
        lowered++;
      }
      return true;
    });
    if (claimed) {
      review = { checked: members.length, lowered };
      for (const m of graced) {
        await notify(m.id, {
          type: "system",
          title: `아른 클럽 ${tierInfo(m.tier).label} 등급 유지 기준에 못 미쳤어요`,
          body: `최근 ${CLUB_WINDOW_DAYS}일 결제가 기준보다 적어 한 달 동안 등급을 그대로 두고, 다음 달 심사에서도 못 미치면 한 단계 내려가요.`,
          href: "/me/club",
        }).catch((err) => console.error("[club:notify]", m.id, err));
      }
    }
  }
  const paybacks = await settleMonthlyPayback(shiftMonth(month, -1));
  return { review, paybacks };
}

/** 지난달(YYYY-MM) 실결제분 월간 페이백. 페이백 위크 기간 결제는 자작 이상 2배(결제 1건 보너스 합산 25% 이하) */
async function settleMonthlyPayback(month: string) {
  const start = new Date(`${month}-01T00:00:00+09:00`);
  const end = new Date(`${shiftMonth(month, 1)}-01T00:00:00+09:00`);
  const { paybackWeekStart, paybackWeekEnd } = await getSettings(["paybackWeekStart", "paybackWeekEnd"]);
  const weekFrom = paybackWeekStart ? new Date(`${paybackWeekStart}T00:00:00+09:00`).getTime() : null;
  const weekTo = paybackWeekEnd ? new Date(`${paybackWeekEnd}T00:00:00+09:00`).getTime() + DAY_MS : null;
  const rows = await db
    .select({ userId: orders.userId, amount: sql<number>`${orders.amount} - ${orders.refundedAmount}`.mapWith(Number), bonus: orders.bonusAmount, paidAt: orders.paidAt, tier: user.clubTier })
    .from(orders)
    .innerJoin(user, eq(user.id, orders.userId))
    .where(and(realPaidOrder(), gte(orders.paidAt, start), lt(orders.paidAt, end), ne(user.clubTier, "knight")));
  const byUser = new Map<string, { tier: string; total: number }>();
  for (const r of rows) {
    if (!r.userId || !r.paidAt) continue;
    const info = tierInfo(r.tier);
    let payback = r.amount * info.payback;
    const inWeek = weekFrom !== null && weekTo !== null && r.paidAt.getTime() >= weekFrom && r.paidAt.getTime() < weekTo;
    if (inWeek && atLeast(r.tier, PAYBACK_WEEK_MIN_TIER)) {
      // 페이백 위크로 늘어나는 몫은 상품 보너스·스텝업·기본 페이백과 합쳐 결제 금액의 25%를 넘지 않게 자른다.
      const extra = r.amount * info.payback * (PAYBACK_WEEK_MULTIPLIER - 1);
      payback += Math.min(extra, Math.max(0, Math.floor(r.amount * BONUS_TOTAL_CAP) - r.bonus - payback));
    }
    const cur = byUser.get(r.userId) ?? { tier: r.tier, total: 0 };
    cur.total += payback;
    byUser.set(r.userId, cur);
  }
  let count = 0;
  for (const [userId, { tier, total }] of byUser) {
    const amount = Math.floor(total);
    if (amount <= 0) continue;
    if (await giveOnce(userId, `payback:${month}`, amount, `아른 클럽 ${tierInfo(tier).label} ${month} 페이백`)) {
      count++;
      await notify(userId, {
        type: "reward",
        title: `${month} 페이백 ${amount.toLocaleString()}${POINT_NAME}을 드렸어요`,
        body: `아른 클럽 ${tierInfo(tier).label} 혜택으로 지난달 결제액의 ${Math.round(tierInfo(tier).payback * 100)}%를 돌려드려요.`,
        href: "/me/club",
      });
    }
  }
  return count;
}

function shiftMonth(month: string, delta: number) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

/** 오늘(KST)이 생일인 남작 이상에게 생일 선물을 연 1회 준다. 2월 29일생은 평년에 2월 28일에 받는다 */
export async function grantBirthdayRewards(now = new Date()) {
  const today = kstDay(now);
  const md = today.slice(5);
  const year = Number(today.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = md === "02-28" && !leap ? ["02-28", "02-29"] : [md];
  const rows = await db
    .select({ id: user.id, tier: user.clubTier })
    .from(user)
    .where(
      and(
        ne(user.clubTier, "knight"),
        isNotNull(user.birthDate),
        isNull(user.deletionRequestedAt),
        or(...days.map((d) => sql`right(${user.birthDate}, 5) = ${d}`)),
      ),
    );
  let count = 0;
  for (const r of rows) {
    const info = tierInfo(r.tier);
    if (info.birthday <= 0) continue;
    if (await giveOnce(r.id, `birthday:${year}`, info.birthday, `아른 클럽 생일 선물`)) {
      count++;
      await notify(r.id, {
        type: "reward",
        title: "생일 축하해요!",
        body: `아른 클럽 ${info.label} 생일 선물 ${info.birthday.toLocaleString()}${POINT_NAME}을 드렸어요.`,
        href: "/me/club",
      });
    }
  }
  return count;
}

/** 출석할 때 더하는 아른 클럽 출석 가산 */
export function clubCheckinBonus(tier: string) {
  return tierInfo(tier).checkinBonus;
}

/**
 * 이번 달 무료 장면 이미지 1장을 쓴다(자작 이상). 쓸 수 있으면 release(실패 시 돌려주기)를 돌려주고, 없으면 null.
 * 하루 한도와 같은 rate_limits 카운터를 달(KST) 단위 키로 쓴다.
 */
export async function claimFreeSceneImage(userId: string, tier: string, now = new Date()) {
  const limit = tierInfo(tier).freeImages;
  if (limit <= 0) return null;
  const key = `club-image:${userId}:${kstDay(now).slice(0, 7)}`;
  if (!(await rateLimit(key, limit, 40 * 86_400))) {
    await releaseRateLimit(key, 1);
    return null;
  }
  return { release: () => releaseRateLimit(key, 1) };
}

/**
 * 활동 기록(대화·출석 때 부른다, 1시간에 한 번만 쓴다). 14일 넘게 쉬다 돌아오면 운영 설정(welcomeBackEnabled)이 켜져 있을 때
 * 3일 웰컴백 혜택(출석 보상 2배)을 연다(E6).
 */
export async function touchActivity(userId: string, now = new Date()) {
  const [me] = await db.select({ last: user.lastActiveAt }).from(user).where(eq(user.id, userId));
  if (!me) return;
  if (me.last && now.getTime() - me.last.getTime() < 3_600_000) return;
  const returning = me.last && now.getTime() - me.last.getTime() >= WELCOME_BACK_ABSENT_DAYS * DAY_MS;
  const { welcomeBackEnabled } = returning ? await getSettings(["welcomeBackEnabled"]) : { welcomeBackEnabled: false };
  await db
    .update(user)
    .set({ lastActiveAt: now, ...(returning && welcomeBackEnabled ? { welcomeBackUntil: new Date(now.getTime() + WELCOME_BACK_DAYS * DAY_MS) } : {}) })
    .where(eq(user.id, userId));
  if (returning && welcomeBackEnabled) {
    await notify(userId, {
      type: "reward",
      title: "다시 와 주셔서 반가워요",
      body: `${WELCOME_BACK_DAYS}일 동안 출석 보상을 ${WELCOME_BACK_CHECKIN_MULTIPLIER}배로 드려요.`,
      href: "/store?tab=rewards",
    });
  }
}

export const WELCOME_BACK_ABSENT_DAYS = 14;
export const WELCOME_BACK_DAYS = 3;
export const WELCOME_BACK_CHECKIN_MULTIPLIER = 2;

/**
 * 14일 넘게 오지 않은 마케팅 수신 동의자에게 복귀 알림 메일을 한 번 보낸다(E6). 대화 내용·캐릭터 이름은 넣지 않는다.
 * 광고성 정보라 제목에 (광고)를 붙이고 수신 거부 방법을 적는다. 야간(21~08시)에는 보내지 않는다(일일 cron은 09시).
 */
export async function sendWelcomeBackMails(now = new Date(), limit = 500) {
  const { welcomeBackEnabled } = await getSettings(["welcomeBackEnabled"]);
  if (!welcomeBackEnabled) return null;
  const cutoff = new Date(now.getTime() - WELCOME_BACK_ABSENT_DAYS * DAY_MS);
  const rows = await db
    .select({ id: user.id, email: user.email, last: user.lastActiveAt, notified: user.welcomeBackNotifiedAt })
    .from(user)
    .where(
      and(
        eq(user.marketingConsent, true),
        lt(user.lastActiveAt, cutoff),
        isNull(user.deletionRequestedAt),
        or(sql`${user.welcomeBackNotifiedAt} is null`, sql`${user.welcomeBackNotifiedAt} < ${user.lastActiveAt}`),
      ),
    )
    .limit(limit);
  const base = process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";
  let sent = 0;
  for (const r of rows) {
    if (!r.last) continue;
    // 모바일 복귀 알림과 같은 미접속 구간을 선점한다. 접속·철회·다른 채널 선점 뒤에는 보내지 않는다.
    const [claimed] = await db.update(user).set({ welcomeBackNotifiedAt: now }).where(and(
      eq(user.id, r.id), eq(user.lastActiveAt, r.last), eq(user.marketingConsent, true), isNull(user.deletionRequestedAt),
      or(isNull(user.welcomeBackNotifiedAt), lt(user.welcomeBackNotifiedAt, r.last)),
    )).returning({ id: user.id });
    if (!claimed) continue;
    try {
      await sendMail({
        to: r.email,
        subject: `(광고) ${APP_NAME}에서 기다리고 있어요`,
        heading: "오랜만이에요",
        body: `다시 들르면 ${WELCOME_BACK_DAYS}일 동안 출석 보상을 ${WELCOME_BACK_CHECKIN_MULTIPLIER}배로 드려요.`,
        actionLabel: "다시 대화하러 가기",
        actionUrl: `${base}/store?tab=rewards`,
        footer: "마케팅 정보 수신에 동의해 보내는 메일이에요. 설정 > 알림에서 마케팅 수신을 끄면 더 받지 않아요.",
      });
      sent++;
    } catch (err) {
      console.error("[club:welcome-mail]", r.id, err);
    }
  }
  return sent;
}

/** 웰컴백 기간이면 출석 보상 배수 */
export function welcomeBackMultiplier(until: Date | null, now = new Date()) {
  return until && until.getTime() > now.getTime() ? WELCOME_BACK_CHECKIN_MULTIPLIER : 1;
}

/**
 * 기념일 카드(E8): 가입 N주년, 캐릭터와 대화를 시작한 지 100일·365일(최근 30일 안에 대화한 방만). 알림만 보낸다.
 * 일일 cron이 하루 한 번 부른다(같은 날 두 번 부르면 알림이 겹친다).
 */
export async function sendAnniversaryCards(now = new Date()) {
  const today = kstDay(now);
  const dayStart = (day: string) => new Date(`${day}T00:00:00+09:00`);
  let sent = 0;
  for (let years = 1; years <= 5; years++) {
    const day = `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
    const joined = await db
      .select({ id: user.id })
      .from(user)
      .where(and(gte(user.createdAt, dayStart(day)), lt(user.createdAt, dayStart(shiftDay(day, 1))), isNull(user.deletionRequestedAt)));
    for (const u of joined) {
      sent++;
      await notify(u.id, { type: "reward", title: `가입한 지 ${years}년이 됐어요`, body: `${APP_NAME}에서 늘 함께해 줘서 고마워요.`, href: "/me" });
    }
  }
  const recent = new Date(now.getTime() - 30 * DAY_MS);
  for (const days of [100, 365]) {
    const day = shiftDay(today, -days);
    const rooms = await db
      .select({ userId: chatRooms.userId, characterId: chatRooms.characterId, name: characters.name })
      .from(chatRooms)
      .innerJoin(characters, eq(characters.id, chatRooms.characterId))
      // 제작자가 지웠거나 탈퇴를 신청한 캐릭터는 이어서 대화할 수 없으니 기념일도 챙기지 않는다.
      .where(
        and(
          ordinaryRoom, gte(chatRooms.createdAt, dayStart(day)),
          lt(chatRooms.createdAt, dayStart(shiftDay(day, 1))),
          gte(chatRooms.lastMessageAt, recent),
          eq(characters.status, "published"),
        ),
      );
    const seen = new Set<string>();
    for (const r of rooms) {
      const key = `${r.userId}:${r.characterId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sent++;
      await notify(r.userId, { type: "reward", title: `${withJosa(r.name, "와")} 대화한 지 ${days}일째예요`, body: "기념일을 축하해요.", href: `/character/${r.characterId}` });
    }
  }
  return sent;
}

/** 선공개 모델을 이 등급이 쓸 수 있는지 (lib/ai/models.ts) */
export function canUseEarlyModel(model: { earlyTier: string; earlyUntil: Date | null }, tier: string, now = new Date()) {
  if (!model.earlyTier || !model.earlyUntil || model.earlyUntil.getTime() <= now.getTime()) return true;
  return atLeast(tier, model.earlyTier as ClubTierId);
}


/** 마이페이지 아른 클럽: 등급·최근 90일 실결제·다음 등급까지·유예·평생 배지·이번 달 무료 이미지·최근 보상 */
export async function getClubSummary(userId: string, now = new Date()) {
  const [me] = await db
    .select({ tier: user.clubTier, best: user.clubBestTier, grace: user.clubGrace, supporter: user.supporterBadge })
    .from(user)
    .where(eq(user.id, userId));
  const amount = await paidAmountSince(userId, new Date(now.getTime() - CLUB_WINDOW_DAYS * DAY_MS));
  const tier = me?.tier ?? "knight";
  const freeLimit = tierInfo(tier).freeImages;
  const [used] = freeLimit
    ? await db
        .select({ count: rateLimits.count })
        .from(rateLimits)
        .where(and(eq(rateLimits.key, `club-image:${userId}:${kstDay(now).slice(0, 7)}`), gte(rateLimits.resetAt, now)))
    : [];
  const rewards = await db
    .select({ key: clubRewards.key, amount: clubRewards.amount, createdAt: clubRewards.createdAt })
    .from(clubRewards)
    .where(eq(clubRewards.userId, userId))
    .orderBy(desc(clubRewards.createdAt))
    .limit(20);
  return {
    tier,
    best: me?.best ?? "knight",
    grace: me?.grace ?? false,
    supporter: me?.supporter ?? false,
    amount90: amount,
    freeImagesLeft: Math.max(0, freeLimit - Number(used?.count ?? 0)),
    rewards,
  };
}
