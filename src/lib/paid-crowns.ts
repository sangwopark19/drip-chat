import "server-only";
import { and, asc, desc, getTableColumns, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminActions, notifications, orderRefunds, orders, pointLots, pointTransactions, storeOrders, user } from "@/db/schema";
import { companyEmail } from "@/components/legal/company";
import { APP_NAME, PAID_POINT_CLAIM_YEARS, POINT_NAME } from "@/lib/config";
import { mailEnabled, sendMail } from "@/lib/mail";
import {
  expiryDayLabel,
  extendedExpiry,
  inExpiryNoticeWindow,
  PAID_EXPIRY_NOTICE_DAYS,
  paidClaimUntil,
  paidExpiresAt,
} from "@/lib/paid-expiry";
import { confirmStoreLot, datedPaid, expireUserLots, renewablePlay, webPaid, type Executor } from "@/lib/points";
import { recordLots } from "@/lib/store/ledger";
import { EXPIRED_REFUND_RATE } from "@/lib/refund-policy";

/*
 * 유료(충전) 크라운 유효기간 운영: 만료일 채우기, 30일 전 안내, 연장, 만료분 소멸, 화면용 조회.
 * 만료 자체(남은 수량 → 만료분)는 차감과 같은 잠금 안에서 해야 해서 lib/points.ts의 expireUserLots가 한다.
 * 날짜 계산은 lib/paid-expiry.ts, 만료분 환불 금액은 lib/refund-policy.ts(quoteRefund의 expired).
 */

const DAY_MS = 86_400_000;
const expiredPct = `${Math.round(EXPIRED_REFUND_RATE * 100)}%`;
const count = (n: number) => n.toLocaleString("ko-KR");

/**
 * 만료일이 없는 유료 묶음에 유효기간을 채운다 (cron).
 * 마이그레이션과 새 코드 반영 사이, 또는 코드를 되돌린 동안 이전 코드가 만든 묶음이 여기에 해당한다.
 */
export async function backfillPaidExpiry() {
  const rows = await db
    .select({ id: pointLots.id, createdAt: pointLots.createdAt })
    .from(pointLots)
    .where(and(webPaid, isNull(pointLots.expiresAt)));
  for (const row of rows) {
    await db
      .update(pointLots)
      .set({ expiresAt: paidExpiresAt(row.createdAt) })
      .where(and(eq(pointLots.id, row.id), webPaid, isNull(pointLots.expiresAt)));
  }
  return rows.length;
}

/** 30일 전 안내 대상: 쓸 수 있는 유료 묶음 중 아직 알리지 않았고, 유효기간이 until 안에 끝나는 것 */
const noticeDue = (now: Date, until: Date) =>
  and(
    datedPaid,
    gt(pointLots.remaining, 0),
    isNull(pointLots.expiryNotifiedAt),
    gt(pointLots.expiresAt, now),
    lte(pointLots.expiresAt, until),
  );

/**
 * 유효기간이 PAID_EXPIRY_NOTICE_DAYS일 안에 끝나는 유료 크라운을 앱 알림과 메일로 알린다 (cron, 묶음마다 한 번).
 * 묶음에 보낸 표시를 먼저 남기고 같은 트랜잭션에서 알림을 넣어, 동시에 두 번 실행돼도 한 번만 나간다.
 * 메일은 그 뒤에 보내고 실패하면 한 번 더 시도한다. 그래도 실패하면 알림만 간 것으로 두고 기록한다(약관: 알림이나 이메일).
 */
export async function notifyPaidExpiry(now = new Date()) {
  const until = new Date(now.getTime() + PAID_EXPIRY_NOTICE_DAYS * DAY_MS);
  const due = await db
    .select({ id: pointLots.id, userId: pointLots.userId })
    .from(pointLots)
    .where(noticeDue(now, until))
    .orderBy(asc(pointLots.userId));
  const byUser = new Map<string, string[]>();
  for (const lot of due) byUser.set(lot.userId, [...(byUser.get(lot.userId) ?? []), lot.id]);

  const base = process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "https://areun.ai";
  const support = companyEmail();
  const result = { users: 0, lots: 0, mails: 0, mailFailed: 0 };
  for (const [userId, ids] of byUser) {
    const claimed = await db.transaction(async (tx) => {
      // 조회와 같은 조건을 다시 건다. 그 사이 연장된 묶음은 새 만료일이 안내 기간 밖이라 여기서 빠지고,
      // 표시가 남지 않아 새 만료일 30일 전에 안내를 받는다.
      const rows = await tx
        .update(pointLots)
        .set({ expiryNotifiedAt: now })
        .where(and(inArray(pointLots.id, ids), noticeDue(now, until)))
        .returning({ remaining: pointLots.remaining, expiresAt: pointLots.expiresAt });
      const lots = rows.flatMap((r) => (r.expiresAt ? [{ remaining: r.remaining, expiresAt: r.expiresAt }] : []));
      if (!lots.length) return null;
      lots.sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
      const total = lots.reduce((sum, l) => sum + l.remaining, 0);
      const first = expiryDayLabel(lots[0].expiresAt);
      const sameDay = lots.every((l) => expiryDayLabel(l.expiresAt) === first);
      const title = `충전 ${POINT_NAME} ${count(total)}개의 유효기간이 ${first}${sameDay ? "에" : "부터"} 끝나요`;
      await tx.insert(notifications).values({
        userId,
        type: "system",
        title,
        body: `끝나기 전에 상점에서 1년 연장할 수 있어요(충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년까지). 유효기간이 지나도 충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년 안에는 남은 금액의 ${expiredPct}를 환불받을 수 있어요.`,
        href: "/store#paid-validity",
      });
      return { lots, title };
    });
    if (!claimed) continue;
    result.users++;
    result.lots += claimed.lots.length;
    if (!mailEnabled()) continue;
    const [account] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
    if (!account?.email) continue;
    const schedule = claimed.lots.map((l) => `${expiryDayLabel(l.expiresAt)}까지 ${count(l.remaining)}개`).join(", ");
    const mail = {
      to: account.email,
      subject: `[${APP_NAME}] 충전 ${POINT_NAME} 유효기간이 곧 끝나요`,
      heading: claimed.title,
      body:
        `충전한 ${POINT_NAME}의 유효기간이 ${PAID_EXPIRY_NOTICE_DAYS}일 안에 끝나요(${schedule}). ` +
        `끝나기 전에 상점에서 '1년 연장'을 누르거나${support ? ` 이메일(${support})로` : " 이메일로"} 요청하면 유효기간을 1년씩 늘릴 수 있어요(충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년까지). ` +
        `유효기간이 지난 뒤에도 충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년 안에는 남은 금액의 ${expiredPct}를 환불받을 수 있고, 환불도${support ? ` 이메일(${support})로` : " 이메일로"} 신청할 수 있어요.`,
      actionLabel: "상점에서 유효기간 확인하기",
      actionUrl: `${base}/store#paid-validity`,
      footer: `이용약관에 따라 충전 ${POINT_NAME}의 유효기간이 끝나기 ${PAID_EXPIRY_NOTICE_DAYS}일 전에 보내는 안내 메일이에요.`,
    };
    try {
      await sendMail(mail).catch(() => sendMail(mail));
      result.mails++;
    } catch (err) {
      // 앱 알림은 이미 갔다. 로그인하지 못하는 계정(이용 정지·탈퇴 대기)은 이 기록을 보고 따로 연락한다.
      console.error("[paid-expiry:mail]", userId, err instanceof Error ? err.message : err);
      result.mailFailed++;
    }
  }
  return result;
}

/**
 * 환불 신청 기간(충전한 날부터 PAID_POINT_CLAIM_YEARS년)이 끝난 만료분을 소멸 처리한다 (cron).
 * 수량은 지우지 않고 lapsed_at만 찍어, 얼마가 소멸했는지 남긴다. 잔액에는 만료 때 이미 빠져 있어 원장에는 적지 않는다.
 */
export async function lapseExpiredPaidLots(now = new Date()) {
  const rows = await db
    .select({ id: pointLots.id, userId: pointLots.userId, createdAt: pointLots.createdAt })
    .from(pointLots)
    .where(and(datedPaid, gt(pointLots.expiredRemaining, 0), isNull(pointLots.lapsedAt)));
  const byUser = new Map<string, string[]>();
  for (const lot of rows) {
    if (paidClaimUntil(lot.createdAt).getTime() > now.getTime()) continue;
    byUser.set(lot.userId, [...(byUser.get(lot.userId) ?? []), lot.id]);
  }
  let lapsed = 0;
  for (const [userId, ids] of byUser) {
    await db.transaction(async (tx) => {
      // 차감·환불과 같은 순서(지갑 → 묶음)로 잠근다.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
      const done = await tx
        .update(pointLots)
        .set({ lapsedAt: now })
        .where(and(inArray(pointLots.id, ids), gt(pointLots.expiredRemaining, 0), isNull(pointLots.lapsedAt)))
        .returning({ amount: pointLots.expiredRemaining });
      const total = done.reduce((sum, l) => sum + l.amount, 0);
      if (!total) return;
      lapsed += done.length;
      await tx.insert(notifications).values({
        userId,
        type: "system",
        title: `유효기간이 지난 충전 ${POINT_NAME} ${count(total)}개의 환불 신청 기간이 끝났어요`,
        body: `충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년이 지나 더는 환불받을 수 없어요.`,
        href: "/store#paid-validity",
      });
    });
  }
  return lapsed;
}

export type PaidExtension = {
  id: string;
  /** 유효기간이 늘어난 수량 */
  amount: number;
  from: Date;
  to: Date;
  /** 유효기간이 이미 끝난 만료분을 되살렸는지 */
  restored: boolean;
};

/**
 * 유료 크라운 유효기간을 1년 늘린다(충전한 날부터 PAID_POINT_CLAIM_YEARS년까지).
 * - noticeWindowOnly: 끝나기 PAID_EXPIRY_NOTICE_DAYS일 전부터만 (회원이 상점에서 직접 연장할 때)
 * - restoreExpired: 이미 끝난 만료분도 되살린다 (운영자 전용. 끝나기 전에 요청했는데 처리가 늦었거나, 이의신청이 받아들여진 경우)
 * 늘린 묶음은 30일 전 안내 표시를 비워 새 만료일 전에 다시 알린다. 결과가 비면 늘릴 수 있는 묶음이 없는 것이다.
 */
export async function extendPaidLots(
  userId: string,
  opts: { lotId?: string; noticeWindowOnly?: boolean; restoreExpired?: boolean; now?: Date } = {},
  executor: Executor = db,
): Promise<PaidExtension[]> {
  const now = opts.now ?? new Date();
  return executor.transaction(async (tx) => {
    // 차감·만료 정리와 같은 순서(지갑 → 묶음)로 잠근다.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    // 지금 끝난 묶음을 먼저 만료분으로 옮겨, 살아 있는 묶음과 만료분이 섞이지 않게 한다.
    await expireUserLots(tx, userId, now);
    const lots = await tx
      .select()
      .from(pointLots)
      .where(
        and(
          eq(pointLots.userId, userId),
          datedPaid,
          isNull(pointLots.lapsedAt),
          opts.lotId ? eq(pointLots.id, opts.lotId) : undefined,
          or(gt(pointLots.remaining, 0), gt(pointLots.expiredRemaining, 0)),
        ),
      )
      .orderBy(sql`${pointLots.expiresAt} asc nulls last`, asc(pointLots.createdAt))
      .for("update");
    // 결제사 결과를 기다리는 환불이 걸린 주문의 만료분은 되살리지 않는다(환불이 거절되면 만료분으로 돌아와야 한다).
    const orderIds = [...new Set(lots.flatMap((l) => (l.orderId && l.expiredRemaining > 0 ? [l.orderId] : [])))];
    const held = new Set(
      orderIds.length
        ? (
            await tx
              .select({ orderId: orderRefunds.orderId })
              .from(orderRefunds)
              .where(and(eq(orderRefunds.status, "pending"), inArray(orderRefunds.orderId, orderIds)))
          ).map((r) => r.orderId)
        : [],
    );
    const done: PaidExtension[] = [];
    let restored = 0;
    for (const lot of lots) {
      const current = lot.expiresAt ?? paidExpiresAt(lot.createdAt);
      const live = current.getTime() > now.getTime();
      if (live) {
        if (lot.remaining <= 0) continue;
        if (opts.noticeWindowOnly && !inExpiryNoticeWindow(current, now)) continue;
      } else if (!opts.restoreExpired || lot.expiredRemaining <= 0 || (lot.orderId && held.has(lot.orderId))) {
        continue;
      }
      const next = extendedExpiry(lot.createdAt, current, now);
      if (!next) continue;
      if (live) {
        await tx.update(pointLots).set({ expiresAt: next, expiryNotifiedAt: null }).where(eq(pointLots.id, lot.id));
        done.push({ id: lot.id, amount: lot.remaining, from: current, to: next, restored: false });
      } else {
        await tx
          .update(pointLots)
          .set({ remaining: sql`${pointLots.remaining} + ${lot.expiredRemaining}`, expiredRemaining: 0, expiresAt: next, expiryNotifiedAt: null })
          .where(eq(pointLots.id, lot.id));
        restored += lot.expiredRemaining;
        done.push({ id: lot.id, amount: lot.expiredRemaining, from: current, to: next, restored: true });
      }
    }
    if (restored > 0) {
      const [wallet] = await tx
        .update(user)
        .set({ points: sql`${user.points} + ${restored}` })
        .where(eq(user.id, userId))
        .returning({ points: user.points });
      // 만료 때 뺀 것을 되돌리는 거래라 같은 종류(기간 만료)에 더하기로 적는다.
      const [entry] = await tx.insert(pointTransactions).values({
        userId,
        amount: restored,
        bonusAmount: 0,
        balanceAfter: wallet.points,
        type: "expire",
        description: `유효기간 연장으로 충전 ${POINT_NAME} 복구`,
      }).returning({ id: pointTransactions.id });
      await recordLots(tx, "restore", entry.id, done.filter(d => d.restored).map(d => ({
        lotRef: d.id, orderId: lots.find(l => l.id === d.id)?.orderId, available: d.amount, expired: -d.amount,
      })));
    }
    return done;
  });
}

export type PaidLotView = {
  origin: "web" | "play";
  id: string;
  orderId: string | null;
  chargedAt: Date;
  amount: number;
  /** 지금 쓸 수 있는 수량 */
  remaining: number;
  /** 유효기간이 지나 쓸 수 없는 수량(환불 대상이거나 소멸) */
  expired: number;
  expiresAt: Date;
  /** 환불을 신청할 수 있는 마지막 때이자 연장 상한 */
  claimUntil: Date;
  state: "live" | "expired" | "lapsed";
  /** 끝나기 PAID_EXPIRY_NOTICE_DAYS일 전부터 true (회원이 직접 연장할 수 있다) */
  inNoticeWindow: boolean;
  /** 1년 늘리면 되는 유효기간. 더 늘릴 수 없으면 null */
  nextExpiry: Date | null;
};

/**
 * 한 회원의 유료 크라운 묶음과 유효기간 (남은 수량이나 만료분이 있는 것만, 먼저 끝나는 순).
 * 요약(summarizePaidLots)이 금액을 빠뜨리지 않도록 개수를 자르지 않는다. 소멸한 만료분은 수량을 지우지 않아 계속 쌓이므로
 * includeLapsed일 때만 읽고, 그때도 쓸 수 있는 묶음·환불 대상 뒤에 둔다.
 */
export async function listPaidLots(userId: string, opts: { includeLapsed?: boolean; now?: Date } = {}, executor: Executor = db): Promise<PaidLotView[]> {
  const now = opts.now ?? new Date();
  const rows = await executor
    .select({ ...getTableColumns(pointLots), play: renewablePlay })
    .from(pointLots)
    .where(
      and(
        eq(pointLots.userId, userId),
        datedPaid,
        or(gt(pointLots.remaining, 0), gt(pointLots.expiredRemaining, 0)),
        opts.includeLapsed ? undefined : isNull(pointLots.lapsedAt),
      ),
    )
    .orderBy(sql`${pointLots.lapsedAt} is not null`, sql`${pointLots.expiresAt} asc nulls last`, desc(pointLots.createdAt));
  return rows.flatMap((lot) => {
    const expiresAt = lot.expiresAt ?? paidExpiresAt(lot.createdAt);
    const claimUntil = paidClaimUntil(lot.createdAt);
    const live = expiresAt.getTime() > now.getTime();
    // cron이 아직 정리하지 않았어도 유효기간이 지났으면 남은 수량을 만료분으로 보여 준다.
    const expired = lot.expiredRemaining + (live ? 0 : lot.remaining);
    const lapsed = !live && (lot.lapsedAt !== null || claimUntil.getTime() <= now.getTime());
    if (lapsed && !opts.includeLapsed) return [];
    return [
      {
        id: lot.id,
        origin: lot.play ? ("play" as const) : ("web" as const),
        orderId: lot.orderId,
        chargedAt: lot.createdAt,
        amount: lot.amount,
        remaining: live ? lot.remaining : 0,
        expired,
        expiresAt,
        claimUntil,
        state: live ? ("live" as const) : lapsed ? ("lapsed" as const) : ("expired" as const),
        inNoticeWindow: inExpiryNoticeWindow(expiresAt, now),
        nextExpiry: extendedExpiry(lot.createdAt, expiresAt, now),
      },
    ];
  });
}

/** 지갑·상점 요약: 가장 먼저 끝나는 유효기간, 곧 끝나는 수량, 환불 대상 만료분 */
export function summarizePaidLots(lots: PaidLotView[]) {
  const live = lots.filter((l) => l.state === "live" && l.remaining > 0);
  const expired = lots.filter((l) => l.state === "expired" && l.expired > 0);
  const soon = live.filter((l) => l.inNoticeWindow);
  return {
    /** 쓸 수 있는 유료 크라운 중 가장 먼저 끝나는 유효기간 */
    nextExpiry: live.length ? live.reduce((a, b) => (a.expiresAt <= b.expiresAt ? a : b)).expiresAt : null,
    /** PAID_EXPIRY_NOTICE_DAYS일 안에 끝나는 수량과, 그중 지금 직접 연장할 수 있는 수량 */
    expiringSoon: soon.reduce((sum, l) => sum + l.remaining, 0),
    extendable: soon.filter((l) => l.nextExpiry).reduce((sum, l) => sum + l.remaining, 0),
    /** 유효기간이 지났지만 아직 환불을 신청할 수 있는 수량과 가장 이른 신청 기한 */
    expired: expired.reduce((sum, l) => sum + l.expired, 0),
    expiredClaimUntil: expired.length ? expired.reduce((a, b) => (a.claimUntil <= b.claimUntil ? a : b)).claimUntil : null,
  };
}

/** 구매처별 유료 잔액만 반환한다. 기기 종류와 관계없이 같은 지갑을 사용한다. */
export async function paidBreakdown(userId: string, executor: Executor = db) {
  const now = new Date();
  const lots = await listPaidLots(userId, { now }, executor);
  const sources = { web: 0, apple: 0, play: 0, playLegacy: 0 };
  for (const lot of lots) sources[lot.origin] += lot.remaining;
  const perpetual = await executor
    .select({ lot: pointLots, order: orders, snapshot: storeOrders })
    .from(pointLots)
    .innerJoin(storeOrders, eq(storeOrders.orderId, pointLots.orderId))
    .innerJoin(orders, eq(orders.id, storeOrders.orderId))
    .where(and(eq(pointLots.userId, userId), eq(pointLots.kind, "paid"), isNull(pointLots.expiresAt), gt(pointLots.remaining, 0)));
  for (const { lot, order, snapshot } of perpetual) {
    if (!confirmStoreLot(lot, order, snapshot)) throw Error("store_lots");
    sources[snapshot.store === "apple" ? "apple" : "playLegacy"] += lot.remaining;
  }
  return { lots, sources, summary: summarizePaidLots(lots) };
}

/** 웹과 앱의 본인 연장을 같은 안내 기간과 감사 기록에 묶는다. */
export async function extendOwnPaidLots(userId: string, executor: Executor) {
  return executor.transaction(async (tx) => {
    const extended = await extendPaidLots(userId, { noticeWindowOnly: true }, tx);
    if (extended.length) {
      await tx.insert(adminActions).values({
        adminId: userId,
        targetType: "user",
        targetId: userId,
        action: "paid_expiry_extend_self",
        note: extended.map((e) => `${e.id.slice(0, 8)} ${e.amount.toLocaleString("ko-KR")}개 ${expiryDayLabel(e.from)} → ${expiryDayLabel(e.to)}`).join(" · ").slice(0, 500),
      });
    }
    return extended;
  });
}
