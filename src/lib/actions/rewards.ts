"use server";

import { randomInt } from "node:crypto";
import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { checkIns, couponRedemptions, coupons, referrals, spins, user } from "@/db/schema";
import { CHARGE_GIFT_DEFAULT_DAYS, couponHolding, GIFT_CODE, kstMonthDay, publicChargeGift } from "@/lib/coupon-gifts";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { checkBadges } from "@/lib/badges";
import { clubCheckinBonus, touchActivity, welcomeBackMultiplier } from "@/lib/club";
import { EVENT_BONUS_DAYS, POINT_NAME, REFERRAL_REWARD } from "@/lib/config";
import { mailEnabled } from "@/lib/mail";
import { isSuspended } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { hasActivePass } from "@/lib/passes";
import { grantPoints, kstDay } from "@/lib/points";
import { loadStreak, monthAttendance } from "@/lib/queries/wallet";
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
  ActionResult<{ balance: number; reward: number; streak: number; monthDays: number; attendanceBonus: number; plusBonus: number }>
> {
  const auth = await rewardUser();
  if (!auth.current) return fail(auth.error);
  const { current } = auth;

  const today = kstDay();
  // 오래 쉬다 돌아왔으면 이 출석부터 웰컴백 혜택을 받도록 활동을 먼저 기록한다.
  await touchActivity(current.id);
  const [{ checkedToday, streak: prev, days }, plus, { attendanceBonuses }, [me]] = await Promise.all([
    loadStreak(current.id, today),
    hasActivePass(current.id, "checkin_plus"),
    rewardSettings(),
    db.select({ tier: user.clubTier, welcomeBackUntil: user.welcomeBackUntil }).from(user).where(eq(user.id, current.id)),
  ]);
  if (checkedToday) return fail("오늘은 이미 출석했어요");
  const streak = prev + 1;
  const monthDays = monthAttendance(days, today) + 1;
  // 누적 출석 보너스는 관리자 설정에서 켰을 때만 더한다.
  const reward = checkinRewardFor(monthDays, plus, attendanceBonuses, {
    club: clubCheckinBonus(me?.tier ?? "knight"),
    welcomeMultiplier: welcomeBackMultiplier(me?.welcomeBackUntil ?? null),
  });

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
    const parts = [reward.attendanceBonus > 0 && `이달 ${monthDays}일째 누적 보너스`, reward.club > 0 && "아른 클럽 가산", reward.welcome > 0 && "웰컴백 2배"].filter(Boolean);
    const label = parts.length ? `출석 체크 (${parts.join("·")} 포함)` : `출석 체크 (${streak}일 연속)`;
    balance = await grantPoints(current.id, reward.total - reward.plus, "checkin", label, opts);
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
        .set({ reward: reward.total - reward.plus, plus: false })
        .where(and(eq(checkIns.userId, current.id), eq(checkIns.day, today)));
    }
  }

  after(() => checkBadges(current.id, "checkin"));
  refresh();
  return ok({ balance, reward: reward.total - reward.plus + plusBonus, streak, monthDays, attendanceBonus: reward.attendanceBonus, plusBonus });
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

export type RedeemedCoupon =
  | { kind: "grant"; title: string; reward: number; balance: number; expiresDays: number | null }
  /** 충전 2배: 받아 두기만 했고, until까지 원하는 충전에 쓰면 maxBonus까지 더 준다 */
  | { kind: "charge_double"; title: string; maxBonus: number | null; until: string | null; expiresDays: number };

export async function redeemCoupon(rawCode: string): Promise<ActionResult<RedeemedCoupon>> {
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
  const double = coupon.kind === "charge_double";
  const until = double && coupon.endsAt ? kstMonthDay(new Date(coupon.endsAt.getTime() - 1)) : null;
  const [mine] = await db
    .select({ code: couponRedemptions.code, usedAt: couponRedemptions.usedAt })
    .from(couponRedemptions)
    .where(and(eq(couponRedemptions.code, code), eq(couponRedemptions.userId, current.id)));
  if (mine && double) {
    return fail(mine.usedAt ? "이미 사용한 쿠폰이에요. 계정당 한 번만 쓸 수 있어요." : `이미 받은 쿠폰이에요. ${until ? `${until}까지 ` : ""}원하는 충전에 한 번 쓸 수 있어요.`);
  }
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

  // 충전 2배는 받아 두기만 한다. 회원이 결제할 때 쓰기로 고른 충전에 붙는다(lib/coupon-gifts.ts).
  if (double) {
    refresh();
    return ok({ kind: "charge_double", title: coupon.title, maxBonus: coupon.maxBonus, until, expiresDays: coupon.bonusExpiresDays ?? CHARGE_GIFT_DEFAULT_DAYS });
  }

  try {
    const balance = await grantPoints(current.id, coupon.reward, "coupon", `쿠폰 '${coupon.title}'`, {
      kind: "bonus",
      expiresInDays: coupon.bonusExpiresDays ?? null,
    });
    refresh();
    return ok({ kind: "grant", title: coupon.title, reward: coupon.reward, balance, expiresDays: coupon.bonusExpiresDays });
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

export type GiftReceipt =
  | { status: "received" | "held" | "used" | "login" | "verify" | "closed" }
  | { status: "error"; error: string };

/**
 * 크리스마스 쿠폰 자동 받기. 이벤트 페이지와 쿠폰 링크로 연 상점이 화면에 나타난 뒤 부른다. 화면을 그리는 요청에서는 받지 않는다.
 * 여러 탭이 동시에 불러도 기본키로 한 번만 받는다. 이미 받았으면 그 상태만 돌려준다.
 */
export async function receiveChristmasGift(): Promise<GiftReceipt> {
  const current = await getCurrentUser();
  if (!current) return { status: "login" };
  const holding = async () => {
    const mine = await couponHolding(current.id, GIFT_CODE);
    return mine && { status: mine.usedAt ? "used" as const : "held" as const };
  };
  const mine = await holding();
  if (mine) return mine;
  if (isSuspended(current)) return { status: "error", error: "이용이 제한된 계정은 쿠폰을 받을 수 없어요." };
  if (mailEnabled() && !current.emailVerified) return { status: "verify" };
  if (!(await publicChargeGift(new Date(), current.id))) return (await holding()) ?? { status: "closed" };
  const result = await redeemCoupon(GIFT_CODE);
  if (result.ok) return { status: "received" };
  // 다른 탭이 먼저 받았으면 오류가 아니라 받은 상태로 보여 준다.
  return (await holding()) ?? { status: "error", error: result.error };
}

// ── 친구 초대 ─────────────────────────────────────────────────────────

const referralSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
  .pipe(z.string().regex(/^[A-Z0-9]{4,16}$/, "초대 코드를 확인해 주세요"));

export async function submitReferralCode(rawCode: string): Promise<ActionResult<{ referrerName: string; reward: number }>> {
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

  const [referrer] = await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.referralCode, code));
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

  // 보상은 등록한 친구가 첫 실결제를 할 때 양쪽에 준다(lib/referrals.ts rewardReferralOnPayment, 30일 한도·인증 확인도 그때 한다).
  (await cookies()).delete(REFERRAL_COOKIE);
  after(() =>
    notify(referrer.id, {
      type: "reward",
      title: "친구가 내 초대 코드를 등록했어요",
      body: `${current.name}님이 첫 결제를 하면 나와 친구 모두 ${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}을 받아요.`,
      href: "/store?tab=rewards",
    }),
  );
  refresh();
  return ok({ referrerName: referrer.name, reward: REFERRAL_REWARD });
}
