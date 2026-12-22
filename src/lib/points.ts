import { and, asc, eq, getTableColumns, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db, type Database } from "@/db";
import { characters, notifications, orderRefunds, orders, pointLots, pointTransactions, storeOrders, user, type OrderRefund } from "@/db/schema";
import { EVENT_BONUS_DAYS, PAID_POINT_CLAIM_YEARS, POINT_NAME } from "@/lib/config";
import { isStoreSource, recordLots, revokedState, type LotMovement, type StoreSource } from "@/lib/store/ledger";
import { paidClaimUntil, paidExpiresAt } from "@/lib/paid-expiry";
import { EXPIRED_REFUND_RATE } from "@/lib/refund-policy";

/*
 * 드립 지갑. 잔액은 묶음(point_lots) 단위로 관리한다.
 * - paid: 웹과 신규 Play 유료분은 충전일부터 1년씩 연장한다. Apple과 종전 Play 지급분은 무기한이다. 유효기간이 지나면 남은 수량을 지우지 않고
 *   만료분(expired_remaining)으로 옮겨, 충전한 날부터 PAID_POINT_CLAIM_YEARS년 안에는 환불 대상으로 남긴다(연장·알림·소멸은 lib/paid-crowns.ts). 제작자 수익 정산 기준.
 * - bonus: 출석·이벤트·쿠폰 등으로 받은 드립. 만료될 수 있다.
 * - dev: 운영자가 제작자에게 주는 개발용 드립(2026-11 클로즈베타 1기 3만)과 청구되지 않은 테스트 결제로 받은 드립. 보너스처럼 정산·등급에서 빠지고 후원에 못 쓰지만,
 *   제작에 필요한 AI 이미지에는 쓸 수 있다. 거래 내역에는 보너스 몫(bonusAmount)으로 남는다.
 * 사용할 때는 보너스(만료가 가까운 것) → 개발용 → 충전 순으로 차감한다. user.points는 합계 캐시다.
 * 다른 작업과 원자적으로 묶어야 하면 마지막 인자로 트랜잭션(tx)을 넘긴다.
 */

export type PointTxType =
  | "signup"
  | "beta_creator"
  | "checkin"
  | "charge"
  | "chat"
  /** 답변 길이 추가 차감 (답변이 끝난 뒤 실제 본문 글자 수로). 제작자 정산에는 들어가고 대화 수로는 세지 않는다 */
  | "length"
  | "refund"
  | "order_refund"
  | "order_refund_release"
  | "admin"
  | "generate"
  | "roulette"
  | "coupon"
  | "referral"
  | "donation"
  | "exchange"
  | "expire"
  | "image"
  | "tts"
  | "pass"
  | "event"
  /** 이벤트 페이지에서 계정당 한 번 받는 혜택 (lib/events.ts, lib/event-rewards.ts) */
  | "event_reward";

export type LotKind = "paid" | "bonus" | "dev";

/** 운영 화면·거래 설명에 쓰는 묶음 종류 이름 */
export const LOT_KIND_LABEL: Record<LotKind, string> = { paid: "유료", bonus: "보너스", dev: "개발용" };

/** db 또는 db.transaction 콜백의 tx */
export type Executor = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export class InsufficientPointsError extends Error {
  constructor(
    public readonly required: number,
    public readonly balance: number,
  ) {
    super("포인트가 부족합니다");
  }
}

export type GrantOptions = {
  /** 이벤트 신청의 고정 혜택 ID와 선택지 */
  eventSource?: `event_reward:${string}:${string}`;
  orderId?: string;
  /** 스토어 검증 명령 전용. 출시 전에는 격리한 모의 주문만 이 경로에 들어온다. */
  storeOrigin?: StoreSource;
  /** 1년 연장형 Play 원주문의 검증된 구매 시점. 기존 무기한 주문과 보너스에는 전달하지 않는다. */
  playPaidAt?: Date;
  /** 결제로 준 보상이면 그 주문(전액 환불 때 남은 만큼 회수, schema pointLots.rewardOrderId) */
  rewardOrderId?: string;
  /** 기본값: charge는 paid, 나머지는 bonus */
  kind?: LotKind;
  /** bonus 유효기간(일). null이면 만료 없음. 기본값: 출석·룰렛 등 이벤트 보너스 기간 */
  expiresInDays?: number | null;
  /** 정해진 시각에 끝나는 혜택(이벤트 크레딧 등). 있으면 expiresInDays보다 먼저 쓴다. 유료 크라운에는 쓰지 않는다 */
  expiresAt?: Date;
  /** 캐릭터 대화와 관련된 거래면 그 캐릭터 (정산 기준) */
  characterId?: string | null;
};

const DAY_MS = 86_400_000;

function expiry(kind: LotKind, days: number | null | undefined, at?: Date) {
  // 유료 크라운은 지급 경로(결제·자동 충전·운영자 지급·사용 취소로 새로 만든 묶음)와 관계없이 만든 날부터 약관의 유효기간을 따른다.
  if (kind === "paid") return paidExpiresAt(new Date());
  if (at) return at;
  if (days === null) return null;
  return new Date(Date.now() + (days ?? EVENT_BONUS_DAYS) * DAY_MS);
}

/** 드립을 적립하고 거래 내역을 남긴다. 적립 후 잔액을 돌려준다. */
export async function grantPoints(
  userId: string,
  amount: number,
  type: PointTxType,
  description = "",
  opts: GrantOptions = {},
  executor: Executor = db,
) {
  if (amount <= 0) return getBalance(userId);
  const kind: LotKind = opts.kind ?? (type === "charge" ? "paid" : "bonus");
  if (opts.playPaidAt && (opts.storeOrigin !== "store:play" || kind !== "paid" || !Number.isFinite(+opts.playPaidAt)))
    throw Error("store_lots");
  if (opts.storeOrigin && (!isStoreSource(opts.storeOrigin) || type !== "charge" || !opts.orderId || opts.rewardOrderId || opts.eventSource)) {
    throw Error("스토어 주문 연결이 올바르지 않습니다.");
  }
  return executor.transaction(async (tx) => {
    const [row] = await tx
      .update(user)
      .set({ points: sql`${user.points} + ${amount}` })
      .where(eq(user.id, userId))
      .returning({ points: user.points });
    if (!row) throw new Error("사용자를 찾을 수 없습니다");
    const [lot] = await tx.insert(pointLots).values({
      userId,
      kind,
      amount,
      remaining: amount,
      source: opts.storeOrigin ?? opts.eventSource ?? type,
      orderId: opts.orderId,
      rewardOrderId: opts.rewardOrderId,
      createdAt: opts.playPaidAt,
      expiresAt: opts.playPaidAt ? paidExpiresAt(opts.playPaidAt) : opts.storeOrigin ? null : expiry(kind, opts.expiresInDays, opts.expiresAt),
    }).returning({ id: pointLots.id });
    const [entry] = await tx.insert(pointTransactions).values({
      userId,
      amount,
      bonusAmount: kind === "paid" ? 0 : amount,
      balanceAfter: row.points,
      type,
      description,
      characterId: opts.characterId ?? null,
    }).returning({ id: pointTransactions.id });
    await recordLots(tx, "grant", entry.id, [{ lotRef: lot.id, orderId: opts.orderId, available: amount }]);
    return row.points;
  });
}

/** 생성이 확정될 때 원장에서 읽은 최초 차감. 거래 시각과 정산 날짜를 구분한다. */
export type ChatChargeSource = { chatChargeId: string; chatChargedAt: Date };

export type SpendResult = {
  balance: number;
  paid: number;
  bonus: number;
  /** 어느 묶음에서 얼마를 썼는지 (환불할 때 같은 묶음·유효기간으로 되돌린다) */
  lots?: { id: string; kind: LotKind; take: number }[];
};

const liveLot = (now: Date) => or(isNull(pointLots.expiresAt), gt(pointLots.expiresAt, now));

// 출처가 비어 있는 과거 묶음도 원주문과 스냅샷 중 하나가 스토어를 가리키면 웹 만료·후원에서 제외한다.
const storeProviders = ["apple", "play", "apple_test", "play_test"];
// SELECT 표현식에서도 비교의 열이 안쪽 주문을 가리키지 않도록 바깥 테이블을 명시한다.
const storeLinked = sql<boolean>`(
  starts_with(${pointLots.source}, 'store:')
  or exists (select 1 from store_orders s where s.order_id = point_lots.order_id)
  or exists (select 1 from ${orders} where ${orders.id} = point_lots.order_id and ${inArray(orders.provider, storeProviders)})
)`;
export const webPaid = and(eq(pointLots.kind, "paid"), sql`not ${storeLinked}`);

// 후원 자격은 webPaid 그대로다. 기간 관리에만 원주문에 조건이 고정된 Play 유료분을 포함한다.
export const renewablePlay = sql<boolean>`(
  ${pointLots.kind} = 'paid' and ${pointLots.source} in ('store:play','') and ${pointLots.rewardOrderId} is null
  and exists (select 1 from store_orders s join orders o on o.id = s.order_id
    where s.order_id=point_lots.order_id and s.renewable_paid and s.store='play'
      and o.user_id=point_lots.user_id and s.paid=point_lots.amount and o.kind='charge'
      and o.amount=s.won and o.provider=case when s.realm='prod' then 'play' else 'play_test' end)
)`;
export const datedPaid = or(webPaid, and(renewablePlay, isNotNull(pointLots.expiresAt)));

/** 빈 출처는 원주문의 계정·구매처·금액과 동결한 지급 조건이 모두 맞을 때만 허용한다. */
export function confirmStoreLot(
  lot: Pick<typeof pointLots.$inferSelect, "userId" | "orderId" | "rewardOrderId" | "source" | "kind" | "amount" | "expiresAt" | "expiredRemaining" | "lapsedAt">,
  order: typeof orders.$inferSelect | null,
  snapshot: typeof storeOrders.$inferSelect | null,
) {
  if (!snapshot && !lot.source.startsWith("store:") && !(lot.orderId && order && storeProviders.includes(order.provider))) return false;
  if (!snapshot || !order || !lot.orderId || lot.rewardOrderId || order.id !== lot.orderId ||
      snapshot.orderId !== lot.orderId || order.userId !== lot.userId || order.kind !== "charge" ||
      !["apple", "play"].includes(snapshot.store) || !["prod", "review", "dev"].includes(snapshot.realm) ||
      order.provider !== snapshot.store + (snapshot.realm === "prod" ? "" : "_test") || order.amount !== snapshot.won ||
      (lot.source !== "" && lot.source !== "store:" + snapshot.store) ||
      (lot.kind !== "paid" && lot.kind !== "bonus") || lot.amount !== snapshot[lot.kind] ||
      (snapshot.renewablePaid && snapshot.store !== "play")) throw Error("store_lots");
  if (snapshot.renewablePaid && lot.kind === "paid") {
    if (!lot.expiresAt) throw Error("store_lots");
  } else if (lot.expiresAt || lot.expiredRemaining || lot.lapsedAt) throw Error("store_lots");
  return true;
}

/**
 * 한 사용자의 만료된 묶음을 정리하고 user.points에서 뺀다 (사용자 행을 잠근 트랜잭션 안에서 호출).
 * 실제로 0으로 만든 양만큼만 빼서 동시 차감·환불과 어긋나지 않게 한다.
 * 유료 크라운은 남은 수량을 만료분(expired_remaining)으로 옮겨 환불 대상으로 남기고, 원장에 보너스와 따로 적는다.
 * 만료 뒤에 실패한 답변의 사용 취소가 같은 묶음으로 돌아와도 다음 정리 때 다시 만료분으로 옮겨진다.
 */
export async function expireUserLots(tx: Executor, userId: string, now: Date) {
  const expired = await tx
    .select({ id: pointLots.id, kind: pointLots.kind, remaining: pointLots.remaining, createdAt: pointLots.createdAt,
      orderId: pointLots.orderId, storeLinked, renewablePlay })
    .from(pointLots)
    .where(
      and(eq(pointLots.userId, userId), gt(pointLots.remaining, 0), isNotNull(pointLots.expiresAt), lte(pointLots.expiresAt, now)),
    )
    .for("update");
  if (!expired.length) return 0;
  let free = 0;
  let paid = 0;
  /** 유료 만료분 중 환불 신청 기간(충전한 날부터 5년)까지 함께 끝난 몫. 유효기간을 상한까지 늘린 묶음이 여기에 해당한다 */
  let lapsed = 0;
  const movements: Record<"paid" | "free", LotMovement[]> = { paid: [], free: [] };
  for (const lot of expired) {
    if (lot.storeLinked && !lot.renewablePlay) throw Error("스토어 묶음의 유효기간 설정을 확인하세요.");
    const isPaid = lot.kind === "paid";
    const gone = isPaid && paidClaimUntil(lot.createdAt).getTime() <= now.getTime();
    const [done] = await tx
      .update(pointLots)
      .set(
        isPaid
          ? { remaining: 0, expiredRemaining: sql`${pointLots.expiredRemaining} + ${lot.remaining}`, ...(gone && { lapsedAt: now }) }
          : { remaining: 0 },
      )
      .where(and(eq(pointLots.id, lot.id), gt(pointLots.remaining, 0)))
      .returning({ id: pointLots.id });
    if (!done) continue;
    movements[isPaid ? "paid" : "free"].push({
      lotRef: lot.id, orderId: lot.orderId, available: -lot.remaining, expired: lot.remaining,
    });
    if (isPaid) paid += lot.remaining;
    else free += lot.remaining;
    if (gone) lapsed += lot.remaining;
  }
  // 보너스·개발용 → 유료 순으로 한 줄씩 적어 원장의 잔액이 이어지게 한다.
  for (const part of [
    { amount: free, bonus: free, description: `보너스 ${POINT_NAME} 유효기간 만료` },
    { amount: paid, bonus: 0, description: `충전 ${POINT_NAME} 유효기간 만료` },
  ]) {
    if (part.amount <= 0) continue;
    const [row] = await tx
      .update(user)
      .set({ points: sql`greatest(${user.points} - ${part.amount}, 0)` })
      .where(eq(user.id, userId))
      .returning({ points: user.points });
    if (!row) continue;
    const [entry] = await tx.insert(pointTransactions).values({
      userId,
      amount: -part.amount,
      bonusAmount: -part.bonus,
      balanceAfter: row.points,
      type: "expire",
      description: part.description,
    }).returning({ id: pointTransactions.id });
    await recordLots(tx, "expire", entry.id, movements[part.bonus ? "free" : "paid"]);
  }
  if (paid > 0) {
    await tx.insert(notifications).values({
      userId,
      type: "system",
      title: `충전 ${POINT_NAME} ${paid.toLocaleString("ko-KR")}개의 유효기간이 끝났어요`,
      body:
        lapsed === paid
          ? `충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년이 지나 환불 신청 기간도 함께 끝났어요.`
          : `충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년 안에는 남은 금액의 ${Math.round(EXPIRED_REFUND_RATE * 100)}%를 환불받을 수 있어요. 상점에서 확인해 주세요.`,
      href: "/store#paid-validity",
    });
  }
  return free + paid;
}

// 기존 베타 지원금과 테스트 충전에는 적용하지 않는다. 잔액 확인과 실제 차감에 같은 조건을 쓴다.
function eventCreditFilter(userId: string, type: PointTxType, characterId?: string | null, sceneImage?: boolean) {
  if (type === "admin" || (type === "image" && !sceneImage)) return undefined;
  const ordinary = sql`not (${pointLots.kind} = 'dev' and starts_with(${pointLots.source}, 'event_reward:'))`;
  if ((type === "chat" || type === "length") && characterId) {
    return or(ordinary, sql`exists (select 1 from ${characters} where ${characters.id} = ${characterId} and ${characters.creatorId} = ${userId})`);
  }
  return ordinary;
}

/** 웹 후원 창과 실제 차감은 유효기간과 구매처를 같은 기준으로 판정한다. */
export async function donationBalance(userId: string, executor: Executor = db) {
  const [row] = await executor
    .select({ value: sql<number>`coalesce(sum(${pointLots.remaining}), 0)::int` })
    .from(pointLots)
    .where(and(eq(pointLots.userId, userId), gt(pointLots.remaining, 0), liveLot(new Date()), webPaid));
  return row.value;
}

/** spendPoints·spendableBalance가 쓸 수 있는 묶음 종류 */
function lotFilter(opts: { bonusOnly?: boolean; paidOnly?: boolean; cashOnly?: boolean; onlyKind?: LotKind }) {
  if (opts.onlyKind) return eq(pointLots.kind, opts.onlyKind);
  if (opts.cashOnly) return eq(pointLots.kind, "paid");
  if (opts.bonusOnly) return inArray(pointLots.kind, ["bonus", "dev"]);
  if (opts.paidOnly) return inArray(pointLots.kind, ["paid", "dev"]);
  return undefined;
}

/**
 * 잔액이 충분할 때만 원자적으로 차감한다. 부족하면 InsufficientPointsError (balance는 지금 쓸 수 있는 양).
 * bonusOnly: 비상업 캐릭터처럼 보너스 드립만 쓸 수 있는 경우(개발용 드립 포함).
 * paidOnly: AI 이미지처럼 충전한(유료) 드립만 쓸 수 있는 경우(개발용 드립 포함).
 * cashOnly: 충전한 유료분만 쓴다. 후원은 옵션과 관계없이 웹 유료분만 허용한다.
 * onlyKind: 운영자 회수처럼 한 종류의 묶음에서만 뺄 때.
 * upTo: 모자라면 오류 대신 쓸 수 있는 만큼만 차감한다 (답변 뒤 추가 차감처럼 이미 준 것의 값을 받을 때).
 */
export async function spendPoints(
  userId: string,
  amount: number,
  type: PointTxType,
  description = "",
  opts: {
    bonusOnly?: boolean; paidOnly?: boolean; cashOnly?: boolean; onlyKind?: LotKind;
    sceneImage?: boolean; characterId?: string | null; upTo?: boolean;
    /** 선차감 자체는 서버가 만든 원장 ID, 추가 차감은 해당 원거래를 받는다. */
    newChatChargeId?: string;
    donationId?: string;
    chatSource?: ChatChargeSource;
  } = {},
  executor: Executor = db,
): Promise<SpendResult> {
  if (amount <= 0) return { balance: await getBalance(userId, executor), paid: 0, bonus: 0, lots: [] };
  return executor.transaction(async (tx) => {
    // 같은 사용자의 동시 차감을 직렬화한다.
    const [owner] = await tx.select({ points: user.points }).from(user).where(eq(user.id, userId)).for("update");
    if (!owner) throw new Error("사용자를 찾을 수 없습니다");
    const now = new Date();
    // cron 전에 만료된 묶음도 지금 정리해 잔액 캐시를 맞춘다.
    await expireUserLots(tx, userId, now);

    const lots = await tx
      .select({ id: pointLots.id, kind: pointLots.kind, remaining: pointLots.remaining, orderId: pointLots.orderId })
      .from(pointLots)
      .where(
        and(
          eq(pointLots.userId, userId),
          gt(pointLots.remaining, 0),
          liveLot(now),
          type === "donation" ? webPaid : lotFilter(opts),
          eventCreditFilter(userId, type, opts.characterId, opts.sceneImage),
        ),
      )
      // 보너스 → 개발용 → 충전, 같은 종류는 만료 임박 → 오래된 순
      .orderBy(
        sql`case ${pointLots.kind} when 'bonus' then 0 when 'dev' then 1 else 2 end`,
        sql`${pointLots.expiresAt} asc nulls last`,
        asc(pointLots.createdAt), asc(pointLots.id),
      );

    const available = lots.reduce((s, l) => s + l.remaining, 0);
    if (available < amount && !opts.upTo) throw new InsufficientPointsError(amount, available);
    const take = Math.min(amount, available);
    if (take <= 0) return { balance: await getBalance(userId, tx), paid: 0, bonus: 0, lots: [] };

    let left = take;
    let paid = 0;
    let bonus = 0;
    const used: { id: string; kind: LotKind; take: number }[] = [];
    for (const lot of lots) {
      if (left === 0) break;
      const take = Math.min(lot.remaining, left);
      await tx
        .update(pointLots)
        .set({ remaining: sql`${pointLots.remaining} - ${take}` })
        .where(eq(pointLots.id, lot.id));
      if (lot.kind === "paid") paid += take;
      else bonus += take;
      used.push({ id: lot.id, kind: lot.kind as LotKind, take });
      left -= take;
    }

    const [row] = await tx
      .update(user)
      .set({ points: sql`${user.points} - ${take}` })
      .where(eq(user.id, userId))
      .returning({ points: user.points });
    // 지갑 잠금을 기다리다가 자정을 지날 수 있다. 선차감 시각은 트랜잭션 시작이 아닌 실제 삽입 시각이다.
    const at = sql`statement_timestamp()`;
    const [entry] = await tx.insert(pointTransactions).values({
      ...(opts.newChatChargeId
        ? { id: opts.newChatChargeId, chatChargeId: opts.newChatChargeId, chatChargedAt: at, createdAt: at }
        : opts.chatSource),
      ...(type === "length" && { createdAt: at }),
      userId,
      amount: -take,
      bonusAmount: -bonus,
      balanceAfter: row.points,
      type,
      description,
      characterId: opts.characterId ?? null,
    }).returning({ id: pointTransactions.id });
    const held = !!opts.newChatChargeId;
    await recordLots(tx, held ? "hold" : "spend", entry.id, used.map((part, index) => ({
      lotRef: part.id, orderId: lots[index].orderId, available: -part.take,
      held: held ? part.take : 0, usage: held ? 0 : part.take,
    })), { donation: opts.donationId, charge: opts.newChatChargeId ?? opts.chatSource?.chatChargeId });
    return { balance: row.points, paid, bonus, lots: used };
  });
}

/**
 * 차감한 묶음 중 나중에 쓴 것부터 amount만큼 고른다(부분 환불용). 차감은 보너스 → 개발용 → 충전 순이므로 충전 드립부터 돌아간다.
 * 묶음 정보가 없으면 충전 몫부터 나눈다.
 */
export function partialSpend(spent: SpendResult, amount: number): SpendResult {
  let left = Math.min(amount, spent.paid + spent.bonus);
  if (!spent.lots?.length) {
    const paid = Math.min(spent.paid, left);
    return { balance: spent.balance, paid, bonus: left - paid };
  }
  const lots: NonNullable<SpendResult["lots"]> = [];
  let paid = 0;
  let bonus = 0;
  for (const lot of [...spent.lots].reverse()) {
    if (left === 0) break;
    const take = Math.min(lot.take, left);
    lots.push({ ...lot, take });
    if (lot.kind === "paid") paid += take;
    else bonus += take;
    left -= take;
  }
  return { balance: spent.balance, paid, bonus, lots };
}

/**
 * 차감했던 몫을 돌려준다. 어느 묶음에서 썼는지 알면 그 묶음에 그대로 되돌려 유효기간이 바뀌지 않게 하고,
 * 모르면(부분 환불 등) 같은 종류의 새 묶음으로 지급한다.
 * characterId를 주면 정산에서 그 캐릭터의 사용분이 줄어든다.
 */
export async function refundPoints(
  userId: string,
  spent: SpendResult | { paid: number; bonus: number },
  description: string,
  opts: { characterId?: string | null; chatSource?: ChatChargeSource } = {},
  executor: Executor = db,
) {
  const amount = spent.paid + spent.bonus;
  if (amount <= 0) return getBalance(userId, executor);
  const characterId = opts.characterId ?? null;
  const lots = "lots" in spent ? spent.lots : undefined;
  // 예약을 소진하면서 일부만 복원하거나 새 묶음을 만들면 다시 복구할 수 없다.
  const exact = lots?.length && lots.reduce((s, l) => s + l.take, 0) === amount;
  if (opts.chatSource && (!exact || lots.some(l => !Number.isSafeInteger(l.take) || l.take <= 0))) {
    throw new Error("대화 차감 묶음이 원장과 일치하지 않습니다.");
  }
  if (exact) {
    return executor.transaction(async (tx) => {
      // 지갑을 가장 먼저 잠근다. 결제 환불 예약·정리(order-refunds)도 같은 지갑 잠금을 먼저 잡으므로,
      // 잠근 뒤 읽는 묶음의 주문 연결과 결과 확인 중인 환불 요청은 최신이고 서로 엇갈려 멈추지 않는다.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
      const lotIds = lots.map((l) => l.id);
      const sources = await tx
        .select({ ...getTableColumns(pointLots), order: orders, snapshot: storeOrders })
        .from(pointLots)
        .leftJoin(orders, eq(orders.id, sql`coalesce(${pointLots.orderId}, ${pointLots.rewardOrderId})`))
        .leftJoin(storeOrders, eq(storeOrders.orderId, pointLots.orderId))
        .where(and(inArray(pointLots.id, lotIds), eq(pointLots.userId, userId)));
      if (opts.chatSource && (sources.length !== lots.length || lots.some(l => !sources.some(s => s.id === l.id && s.kind === l.kind)))) {
        throw new Error("대화 차감 묶음을 찾을 수 없거나 종류가 바뀌었습니다.");
      }
      const orderIds = [...new Set(sources.flatMap((s) => (s.order && !s.rewardOrderId ? [s.order.id] : [])))];
      const pending = orderIds.length
        ? await tx
            .select()
            .from(orderRefunds)
            .where(and(eq(orderRefunds.status, "pending"), inArray(orderRefunds.orderId, orderIds)))
            .orderBy(asc(orderRefunds.id))
            .for("update")
        : [];
      const late = new Map<string, { request: OrderRefund; entries: OrderRefund["lots"] }>();
      const withheldOrders = new Set<string>();
      let restored = 0;
      let restoredBonus = 0;
      let withheld = 0;
      let withheldBonus = 0;
      const movements: LotMovement[] = [];
      for (const lot of lots) {
        const source = sources.find((s) => s.id === lot.id);
        if (!source) continue;
        const kind = source.kind;
        const order = source.order;
        // 쿠폰·초대 보상은 전액 환불 완료 때만 회수한다. 처리 중에 복구한 몫도 완료 시 revokeOrderRewards가 회수한다.
        const request = !source.rewardOrderId && order && pending.find((r) => r.orderId === order.id);
        // 결제 환불이 끝났거나(전액 취소·보너스 회수) 끝나면 회수될 몫(전액 환불·보너스)은 지갑에 돌려주지 않는다.
        // 결과 확인 중이면 그 환불 요청에 묶어 두고, 환불이 거절되면 보류 해제 때 함께 돌려준다.
        const reclaimed = !!order && (order.status === "canceled" || (!source.rewardOrderId && order.refundedAmount > 0 && kind === "bonus"));
        const held = !!order && !!request && (request.previousAmount + request.amount === order.amount || kind === "bonus");
        const store = confirmStoreLot(source, order, source.snapshot);
        const gap = store ? (await revokedState(tx, lot.id)).gap : 0;
        const offset = store ? Math.min(lot.take, gap) : reclaimed || held ? lot.take : 0;
        const restore = lot.take - offset;
        movements.push({
          lotRef: lot.id, orderId: source.rewardOrderId ? null : order?.id, available: restore,
          ...(opts.chatSource ? { held: -lot.take } : { usage: -lot.take }),
          ...(store ? { gap: -offset } : { revoked: offset }),
        });
        if (order && offset > 0) {
          withheldOrders.add(order.orderName);
          withheld += offset;
          if (kind !== "paid") withheldBonus += offset;
          if (held && !reclaimed && request) {
            const entry = late.get(request.id) ?? { request, entries: [] };
            entry.entries.push({ id: lot.id, kind, take: lot.take, late: true });
            late.set(request.id, entry);
          }
        }
        if (!restore) continue;
        const [updated] = await tx
          .update(pointLots)
          .set({ remaining: sql`${pointLots.remaining} + ${restore}` })
          .where(and(eq(pointLots.id, lot.id), eq(pointLots.userId, userId)))
          .returning({ kind: pointLots.kind });
        if (updated) {
          restored += restore;
          if (updated.kind !== "paid") restoredBonus += restore;
        }
      }
      for (const { request, entries } of late.values()) {
        await tx.update(orderRefunds).set({ lots: [...request.lots, ...entries] }).where(eq(orderRefunds.id, request.id));
      }
      const [before] = await tx.select({ points: user.points }).from(user).where(eq(user.id, userId));
      if (!before) throw new Error("사용자를 찾을 수 없습니다");
      if (opts.chatSource && (restored + withheld !== amount || restoredBonus + withheldBonus !== spent.bonus)) {
        throw new Error("대화 차감 복구 수량이 원장과 일치하지 않습니다.");
      }
      if (!restored && !withheld) return before.points;
      const balance = before.points + restored;
      if (restored) await tx.update(user).set({ points: sql`${user.points} + ${restored}` }).where(eq(user.id, userId));
      // 실패한 답변의 사용 취소는 지갑에 못 돌려줘도 남긴다(사용량·제작자 정산에서 빠지도록). 못 돌려준 몫은 결제 환불 회수로 바로 뺀다.
      const [refund] = await tx.insert(pointTransactions).values({
        userId,
        amount: restored + withheld,
        bonusAmount: restoredBonus + withheldBonus,
        balanceAfter: balance + withheld,
        type: "refund",
        ...opts.chatSource,
        description,
        characterId,
      }).returning({ id: pointTransactions.id });
      await recordLots(tx, "refund", refund.id, movements, { charge: opts.chatSource?.chatChargeId });
      if (withheld > 0) {
        await tx.insert(pointTransactions).values({
          userId,
          amount: -withheld,
          bonusAmount: -withheldBonus,
          balanceAfter: balance,
          type: "order_refund",
          description: [...withheldOrders].join(", "),
        });
      }
      // 복구 전 이미 만료된 묶음은 즉시 만료분으로 옮긴 뒤 실제 잔액을 돌려준다.
      const now = new Date();
      if (restored && sources.some(s => (opts.chatSource || s.snapshot?.renewablePaid) && s.expiresAt && s.expiresAt <= now)) {
        return balance - await expireUserLots(tx, userId, now);
      }
      return balance;
    });
  }
  let balance = 0;
  if (spent.paid > 0) balance = await grantPoints(userId, spent.paid, "refund", description, { kind: "paid", characterId }, executor);
  if (spent.bonus > 0) balance = await grantPoints(userId, spent.bonus, "refund", description, { kind: "bonus", characterId }, executor);
  return balance;
}

export async function getBalance(userId: string, executor: Executor = db) {
  const [row] = await executor.select({ points: user.points }).from(user).where(eq(user.id, userId));
  return row?.points ?? 0;
}

/** 지금 쓸 수 있는 드립 (만료되지 않은 묶음 합계). bonusOnly는 spendPoints와 같다 */
export async function spendableBalance(userId: string, opts: { bonusOnly?: boolean; characterId?: string } = {}) {
  return (await spendableSummary(userId, opts)).value;
}

export async function spendableSummary(userId: string, opts: { bonusOnly?: boolean; characterId?: string }) {
  const now = new Date();
  const [row] = await db
    .select({ value: sql<number>`coalesce(sum(${pointLots.remaining}), 0)::int`, expires: sql<string | null>`min(${pointLots.expiresAt})` })
    .from(pointLots)
    .where(
      and(
        eq(pointLots.userId, userId),
        gt(pointLots.remaining, 0),
        liveLot(now),
        lotFilter(opts),
        eventCreditFilter(userId, "chat", opts.characterId),
      ),
    );
  return { value: row?.value ?? 0, expires: row?.expires ? new Date(row.expires).getTime() : null };
}

/** 지갑 구성: 유료·보너스·개발용 잔액과 7일 안에 만료될 드립. imageUsable은 AI 이미지에 쓸 수 있는 양(충전 + 개발용) */
export async function getWallet(userId: string, executor: Executor = db) {
  const now = new Date();
  const soon = new Date(now.getTime() + 7 * DAY_MS);
  const [row] = await executor
    .select({
      paid: sql<number>`coalesce(sum(${pointLots.remaining}) filter (where ${pointLots.kind} = 'paid'), 0)::int`,
      bonus: sql<number>`coalesce(sum(${pointLots.remaining}) filter (where ${pointLots.kind} = 'bonus'), 0)::int`,
      dev: sql<number>`coalesce(sum(${pointLots.remaining}) filter (where ${pointLots.kind} = 'dev'), 0)::int`,
      expiringSoon: sql<number>`coalesce(sum(${pointLots.remaining}) filter (where ${pointLots.expiresAt} <= ${soon.toISOString()}), 0)::int`,
      nextExpiry: sql<string | null>`min(${pointLots.expiresAt})`,
    })
    .from(pointLots)
    .where(and(eq(pointLots.userId, userId), gt(pointLots.remaining, 0), liveLot(now)));
  const paid = row?.paid ?? 0;
  const dev = row?.dev ?? 0;
  return {
    paid,
    bonus: row?.bonus ?? 0,
    dev,
    imageUsable: paid + dev,
    expiringSoon: row?.expiringSoon ?? 0,
    nextExpiry: row?.nextExpiry ? new Date(row.nextExpiry) : null,
  };
}

/** 만료된 보너스 묶음을 정리한다 (cron). 정리한 사용자 수를 돌려준다. */
export async function expirePointLots(now = new Date()) {
  const users = await db
    .selectDistinct({ userId: pointLots.userId })
    .from(pointLots)
    .where(and(gt(pointLots.remaining, 0), isNotNull(pointLots.expiresAt), lte(pointLots.expiresAt, now)));
  let count = 0;
  for (const { userId } of users) {
    const amount = await db.transaction(async (tx) => {
      // 차감과 같은 순서로 사용자 행을 먼저 잠근다.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
      return expireUserLots(tx, userId, now);
    });
    if (amount > 0) count++;
  }
  return count;
}

/** KST 기준 날짜 문자열 */
export function kstDay(date = new Date()) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** KST 기준 하루 전/후 날짜 */
export function shiftDay(day: string, delta: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
