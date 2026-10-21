"use server";

import { randomInt } from "node:crypto";
import { and, count, eq, gt, gte, isNull, lte, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { checkIns, couponRedemptions, coupons, referrals, spins, user } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { checkBadges } from "@/lib/badges";
import { EVENT_BONUS_DAYS, POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_MONTHLY_CAP, REFERRAL_REWARD } from "@/lib/config";
import { mailEnabled } from "@/lib/mail";
import { isSuspended } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { hasActivePass } from "@/lib/passes";
import { grantPoints, kstDay } from "@/lib/points";
import { loadStreak } from "@/lib/queries/wallet";
import { rateLimit } from "@/lib/rate-limit";
import { checkinRewardFor, type RouletteSlot } from "@/lib/rewards-config";
import { getCurrentUser } from "@/lib/session";
import { rewardSettings } from "@/lib/settings";
import { REFERRAL_COOKIE, REFERRAL_ENTRY_DAYS } from "@/components/store/referral-cookie";

/*
 * 리워드: 출석 체크, 룰렛, 쿠폰, 친구 초대.
 * 지급액은 모두 서버 설정값으로 정하고, 하루 1회·1인 1회는 기본키로 막는다.
 * 메일 인증을 쓸 수 있는 환경에서는 이메일을 인증한 계정만 받을 수 있다 (다계정 남용 방지).
 */

const REWARD_VERIFY_MESSAGE = "이메일 인증을 마친 계정만 보상을 받을 수 있어요. 설정 > 계정에서 인증해 주세요";

async function rewardUser() {
  const current = await getCurrentUser();
  if (!current) return { error: "로그인이 필요합니다" } as const;
  if (isSuspended(current)) return { error: "이용이 제한된 계정은 보상을 받을 수 없어요" } as const;
  if (mailEnabled() && !current.emailVerified) return { error: REWARD_VERIFY_MESSAGE } as const;
  return { current } as const;
}

// ── 출석 체크 ─────────────────────────────────────────────────────────

export async function checkIn(): Promise<
  ActionResult<{ balance: number; reward: number; streak: number; streakBonus: number; plusBonus: number }>
> {
  const auth = await rewardUser();
  if (!auth.current) return fail(auth.error);
  const { current } = auth;

  const today = kstDay();
  const [{ checkedToday, streak: prev }, plus, { streakBonuses }] = await Promise.all([
    loadStreak(current.id, today),
    hasActivePass(current.id, "checkin_plus"),
    rewardSettings(),
  ]);
  if (checkedToday) return fail("오늘은 이미 출석했어요");
  const streak = prev + 1;
  // 연속 출석 보너스는 관리자 설정에서 켰을 때만 더한다.
  const reward = checkinRewardFor(streak, plus, streakBonuses);

  // (user_id, day) 기본키로 하루 한 번만 기록된다.
  const inserted = await db
    .insert(checkIns)
    .values({ userId: current.id, day: today, reward: reward.total, plus: reward.plus > 0 })
    .onConflictDoNothing()
    .returning({ day: checkIns.day });
  if (inserted.length === 0) return fail("오늘은 이미 출석했어요");

  const opts = { kind: "bonus" as const, expiresInDays: EVENT_BONUS_DAYS };
  let balance: number;
  try {
    const label = reward.streakBonus > 0 ? `출석 체크 (${streak}일 연속 보너스 포함)` : `출석 체크 (${streak}일째)`;
    balance = await grantPoints(current.id, reward.base + reward.streakBonus, "checkin", label, opts);
  } catch (err) {
    // 기본 보상을 못 줬으면 출석 기록을 지워 다시 시도할 수 있게 한다.
    console.error("[checkin]", err);
    await db.delete(checkIns).where(and(eq(checkIns.userId, current.id), eq(checkIns.day, today)));
    return fail("출석 보상을 지급하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
  let plusBonus = 0;
  if (reward.plus > 0) {
    try {
      balance = await grantPoints(current.id, reward.plus, "checkin", "출석 플러스 보너스", opts);
      plusBonus = reward.plus;
    } catch (err) {
      console.error("[checkin:plus]", err);
      await db
        .update(checkIns)
        .set({ reward: reward.base + reward.streakBonus, plus: false })
        .where(and(eq(checkIns.userId, current.id), eq(checkIns.day, today)));
    }
  }

  after(() => checkBadges(current.id, "checkin"));
  refresh();
  return ok({ balance, reward: reward.base + reward.streakBonus + plusBonus, streak, streakBonus: reward.streakBonus, plusBonus });
}

// ── 룰렛 ──────────────────────────────────────────────────────────────

/** 가중치 추첨. 소수 가중치도 정수로 바꿔 균등 난수로 고른다. */
function drawRoulette(slots: readonly RouletteSlot[]) {
  const weights = slots.map((r) => Math.round(r.weight * 100));
  const total = weights.reduce((s, w) => s + w, 0);
  let pick = randomInt(total);
  for (let i = 0; i < weights.length; i++) {
    if (pick < weights[i]) return i;
    pick -= weights[i];
  }
  return 0;
}

/**
 * 룰렛 돌리기: KST 하루 1회. 결과(칸 번호)를 돌려주고, 화면은 회전이 끝난 뒤 새로고침한다.
 * (회전 중에 화면이 바뀌지 않도록 여기서는 refresh()를 부르지 않는다)
 * 칸과 운영 여부는 관리자 설정(rouletteEnabled·rouletteSlots)을 따른다.
 */
export async function spinRoulette(): Promise<ActionResult<{ index: number; amount: number; balance: number }>> {
  const auth = await rewardUser();
  if (!auth.current) return fail(auth.error);
  const { current } = auth;

  const { roulette } = await rewardSettings();
  if (!roulette) return fail("지금은 룰렛을 운영하지 않아요");
  const index = drawRoulette(roulette);
  const amount = roulette[index].amount;
  const day = kstDay();
  const inserted = await db
    .insert(spins)
    .values({ userId: current.id, day, reward: amount })
    .onConflictDoNothing()
    .returning({ day: spins.day });
  if (inserted.length === 0) return fail("룰렛은 하루에 한 번만 돌릴 수 있어요");

  try {
    const balance = await grantPoints(current.id, amount, "roulette", `오늘의 룰렛 ${amount.toLocaleString()}${POINT_NAME}`, {
      kind: "bonus",
      expiresInDays: EVENT_BONUS_DAYS,
    });
    return ok({ index, amount, balance });
  } catch (err) {
    console.error("[roulette]", err);
    await db.delete(spins).where(and(eq(spins.userId, current.id), eq(spins.day, day)));
    return fail("보상을 지급하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

// ── 쿠폰 ──────────────────────────────────────────────────────────────

const couponSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
  .pipe(z.string().regex(/^[A-Z0-9_-]{3,32}$/, "쿠폰 코드를 확인해 주세요"));

class CouponError extends Error {}

export async function redeemCoupon(rawCode: string): Promise<ActionResult<{ title: string; reward: number; balance: number; expiresDays: number | null }>> {
  const auth = await rewardUser();
  if (!auth.current) return fail(auth.error);
  const { current } = auth;

  const parsed = couponSchema.safeParse(rawCode);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "쿠폰 코드를 확인해 주세요");
  const code = parsed.data;

  // 코드 대입을 막는다: 10분에 10번
  if (!(await rateLimit(`coupon:${current.id}`, 10, 600))) return fail("잠시 후 다시 시도해 주세요");

  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, code));
  const now = new Date();
  if (!coupon || !coupon.active) return fail("유효하지 않은 쿠폰 코드예요");
  if (coupon.startsAt && coupon.startsAt > now) {
    const from = coupon.startsAt.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
    return fail(`${from}부터 사용할 수 있는 쿠폰이에요`);
  }
  if (coupon.endsAt && coupon.endsAt <= now) return fail("사용 기간이 끝난 쿠폰이에요");
  const [mine] = await db
    .select({ code: couponRedemptions.code })
    .from(couponRedemptions)
    .where(and(eq(couponRedemptions.code, code), eq(couponRedemptions.userId, current.id)));
  if (mine) return fail("이미 등록한 쿠폰이에요");
  if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) return fail("준비된 수량이 모두 소진된 쿠폰이에요");

  try {
    await db.transaction(async (tx) => {
      const used = await tx
        .insert(couponRedemptions)
        .values({ code, userId: current.id })
        .onConflictDoNothing()
        .returning({ code: couponRedemptions.code });
      if (used.length === 0) throw new CouponError("이미 등록한 쿠폰이에요");
      // 사용 수는 조건부로 원자적으로 늘린다. 실패하면 위의 등록 기록도 함께 취소된다.
      const counted = await tx
        .update(coupons)
        .set({ redeemedCount: sql`${coupons.redeemedCount} + 1` })
        .where(
          and(
            eq(coupons.code, code),
            eq(coupons.active, true),
            or(isNull(coupons.maxRedemptions), sql`${coupons.redeemedCount} < ${coupons.maxRedemptions}`),
            or(isNull(coupons.startsAt), lte(coupons.startsAt, now)),
            or(isNull(coupons.endsAt), gt(coupons.endsAt, now)),
          ),
        )
        .returning({ code: coupons.code });
      if (counted.length === 0) throw new CouponError("준비된 수량이 모두 소진된 쿠폰이에요");
    });
  } catch (err) {
    if (err instanceof CouponError) return fail(err.message);
    console.error("[coupon]", err);
    return fail("쿠폰을 등록하지 못했어요. 잠시 후 다시 시도해 주세요");
  }

  try {
    const balance = await grantPoints(current.id, coupon.reward, "coupon", `쿠폰 '${coupon.title}'`, {
      kind: "bonus",
      expiresInDays: coupon.bonusExpiresDays ?? null,
    });
    refresh();
    return ok({ title: coupon.title, reward: coupon.reward, balance, expiresDays: coupon.bonusExpiresDays });
  } catch (err) {
    console.error("[coupon:grant]", err);
    // 지급에 실패하면 등록을 되돌려 다시 시도할 수 있게 한다.
    await db.transaction(async (tx) => {
      await tx.delete(couponRedemptions).where(and(eq(couponRedemptions.code, code), eq(couponRedemptions.userId, current.id)));
      await tx
        .update(coupons)
        .set({ redeemedCount: sql`greatest(${coupons.redeemedCount} - 1, 0)` })
        .where(eq(coupons.code, code));
    });
    return fail("쿠폰 보상을 지급하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

// ── 친구 초대 ─────────────────────────────────────────────────────────

const referralSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
  .pipe(z.string().regex(/^[A-Z0-9]{4,16}$/, "초대 코드를 확인해 주세요"));

export async function submitReferralCode(rawCode: string): Promise<ActionResult<{ referrerName: string; reward: number; balance: number }>> {
  const auth = await rewardUser();
  if (!auth.current) return fail(auth.error);
  const { current } = auth;

  const parsed = referralSchema.safeParse(rawCode);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "초대 코드를 확인해 주세요");
  const code = parsed.data;

  if (!(await rateLimit(`referral:${current.id}`, 10, 600))) return fail("잠시 후 다시 시도해 주세요");

  const [me] = await db.select({ createdAt: user.createdAt, referralCode: user.referralCode }).from(user).where(eq(user.id, current.id));
  if (!me) return fail("로그인이 필요합니다");
  if (Date.now() - me.createdAt.getTime() > REFERRAL_ENTRY_DAYS * 86_400_000) {
    return fail(`초대 코드는 가입 후 ${REFERRAL_ENTRY_DAYS}일 안에만 등록할 수 있어요`);
  }
  if (me.referralCode === code) return fail("내 초대 코드는 등록할 수 없어요");

  const [already] = await db.select({ id: referrals.referrerId }).from(referrals).where(eq(referrals.refereeId, current.id));
  if (already) return fail("이미 초대 코드를 등록했어요");

  const [referrer] = await db
    .select({ id: user.id, name: user.name, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.referralCode, code));
  if (!referrer) return fail("존재하지 않는 초대 코드예요");
  if (referrer.id === current.id) return fail("내 초대 코드는 등록할 수 없어요");
  // 서로의 코드를 주고받는 것은 막는다.
  const [reverse] = await db
    .select({ id: referrals.refereeId })
    .from(referrals)
    .where(and(eq(referrals.refereeId, referrer.id), eq(referrals.referrerId, current.id)));
  if (reverse) return fail("나를 초대한 친구의 코드는 등록할 수 없어요");

  const inserted = await db
    .insert(referrals)
    .values({ refereeId: current.id, referrerId: referrer.id })
    .onConflictDoNothing()
    .returning({ id: referrals.refereeId });
  if (inserted.length === 0) return fail("이미 초대 코드를 등록했어요");

  // 다계정 남용을 막기 위해 추천한 사람의 보상은 최근 30일 REFERRAL_MONTHLY_CAP명까지만 준다.
  const [{ value: recentReferrals }] = await db
    .select({ value: count() })
    .from(referrals)
    .where(and(eq(referrals.referrerId, referrer.id), gte(referrals.createdAt, new Date(Date.now() - 30 * 86_400_000))));
  const overCap = recentReferrals > REFERRAL_MONTHLY_CAP;
  // 추천한 사람도 이메일을 인증한 계정이어야 보상을 받는다.
  const referrerUnverified = mailEnabled() && !referrer.emailVerified;
  const referrerRewarded = !overCap && !referrerUnverified;

  let balance: number;
  try {
    const opts = { kind: "bonus" as const, expiresInDays: REFERRAL_BONUS_DAYS };
    balance = await grantPoints(current.id, REFERRAL_REWARD, "referral", `${referrer.name}님의 초대로 가입`, opts);
    if (referrerRewarded) await grantPoints(referrer.id, REFERRAL_REWARD, "referral", `${current.name}님 초대 성공`, opts);
  } catch (err) {
    console.error("[referral]", err);
    return fail("보상을 지급하는 중 문제가 생겼어요. 고객센터로 문의해 주세요");
  }

  (await cookies()).delete(REFERRAL_COOKIE);
  after(() =>
    notify(
      referrer.id,
      referrerRewarded
        ? {
            type: "reward",
            title: `친구 초대 보상 ${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}을 받았어요`,
            body: `${current.name}님이 내 초대 코드를 등록했어요.`,
            href: "/store?tab=rewards",
          }
        : {
            type: "reward",
            title: "친구가 내 초대 코드를 등록했어요",
            body: referrerUnverified
              ? "이메일 인증을 마친 계정만 초대 보상을 받을 수 있어 이번에는 보상이 지급되지 않았어요."
              : `최근 30일 초대 보상은 ${REFERRAL_MONTHLY_CAP}명까지라 이번에는 보상이 지급되지 않았어요.`,
            href: "/store?tab=rewards",
          },
    ),
  );
  refresh();
  return ok({ referrerName: referrer.name, reward: REFERRAL_REWARD, balance });
}
