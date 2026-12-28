import "server-only";
import { createHash } from "node:crypto";
import { and, count, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sum } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/db";
import { autoRecharges, orders, user, type Order } from "@/db/schema";
import { countsAsRealPayment, TEST_ORDER_PROVIDERS, WEB_ORDER_PROVIDERS, type PaymentProvider } from "@/lib/payment-types";
import { PAY_METHOD_LABEL, TOSS_CHARGE_LIMIT, type PayGateway, type PayMethod } from "@/lib/pay-methods";
import { isTossOrder, isTossReviewer, tossLiveConfig, tossReviewConfig, type Buyer } from "@/lib/toss-review";
import { getActiveBillingCard } from "@/lib/billing-cards";
import { realPaidOrder, refreshClubTier } from "@/lib/club";
import { chargeQuote, stepUpAmount, type ChargeProduct } from "@/lib/charge-quote";
import { CHARGE_PRODUCTS, MOCK_PAYMENTS_ENABLED, POINT_NAME } from "@/lib/config";
import {
  approveFirstPay,
  approveFirstPayBilling,
  cancelFirstPay,
  cancelFirstPayBilling,
  firstPayConfig,
  type FirstPayApproval,
} from "@/lib/firstpay";
import { isAdultVerificationValid } from "@/lib/identity/policy";
import { notify } from "@/lib/notifications";
import { findPassProduct, grantPass } from "@/lib/passes";
import { chargeGiftTaken, claimChargeGift, GIFT_KEPT, usableChargeGift, type ChargeGift } from "@/lib/coupon-gifts";
import { grantPoints, kstDay, type Executor } from "@/lib/points";
import { rewardFanOnPayment, rewardReferralOnPayment } from "@/lib/referrals";
import { stepUpRateFor, type StepUpRate } from "@/lib/rewards-config";
import { rewardSettings } from "@/lib/settings";
import { AUTO_RECHARGE_INTERVAL_MS, AUTO_RECHARGE_MAX_FAILS } from "@/components/store/auto-recharge-options";

/*
 * 결제 주문. 결제사는 환경 변수로 고른다.
 * - firstpay: FIRSTPAY_MX_ID + FIRSTPAY_PASS_KEY 가 있으면 한국결제네트웍스(KPN) 퍼스트페이 결제창 (lib/firstpay.ts)
 *   자동 충전은 등록한 카드의 정기결제 빌키로 승인한다(lib/billing-cards.ts).
 *   FIRSTPAY_ENV=product가 아니면 개발계(가상 승인)라, 운영 빌드에서는 관리자와 FIRSTPAY_TEST_EMAILS 계정만 결제할 수 있다.
 * - toss: 기본 결제사로 선택하지 않는다. 일반 회원에게는 관리자가 연 결제수단(카카오페이 등)만 라이브 키로 받고(lib/pay-routing.ts),
 *   지정된 심사 회원은 별도 테스트 키로 토스 일반결제만 사용한다.
 *   https://docs.tosspayments.com/guides/v2/payment-window/integration
 * - mock: 개발 환경(또는 ENABLE_MOCK_PAYMENTS=true)에서 결제 없이 바로 지급
 * 금액은 항상 서버의 상품 정의로 정하고, 승인 시 주문 금액과 대조한다.
 */

export { countsAsRealPayment, TEST_ORDER_PROVIDERS, type PaymentProvider };
export type OrderKind = "charge" | "pass";

export function paymentProvider(): PaymentProvider {
  if (firstPayConfig()) return "firstpay";
  if (MOCK_PAYMENTS_ENABLED) return "mock";
  return "none";
}

/** 퍼스트페이 개발계(가상 승인)를 쓰는 중인지. 실제로 청구되지 않는다 */
export function firstPayTestMode() {
  const cfg = firstPayConfig();
  return Boolean(cfg && !cfg.live);
}

function firstPayTesters() {
  return new Set(
    (process.env.FIRSTPAY_TEST_EMAILS ?? "")
      .split(",")
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * 이 사용자가 쓸 수 있는 결제사. 운영 빌드에서 퍼스트페이 개발계는 결제 없이 재화를 받을 수 있어,
 * 실 MID 발급 전 심사·검수용으로 관리자와 FIRSTPAY_TEST_EMAILS 계정에만 연다. 나머지는 결제 준비 중으로 본다.
 */
export function paymentProviderFor(user: Buyer | null): PaymentProvider {
  // 키 누락·오설정 때도 심사 계정이 KPN 실결제나 모의 결제로 넘어가면 안 된다.
  if (isTossReviewer(user)) return tossReviewConfig() ? "toss" : "none";
  const provider = paymentProvider();
  if (provider !== "firstpay" || !firstPayTestMode() || process.env.NODE_ENV !== "production") return provider;
  if (user && (user.role === "admin" || firstPayTesters().has(user.email.toLowerCase()))) return provider;
  return "none";
}

/** 결제사별 테스트 주문은 원래 결제 환경을 보존하고 매출에서 뺀다. */
function orderProviderValue(provider: Exclude<PaymentProvider, "none">) {
  if (provider === "toss") return "toss_test";
  return provider === "firstpay" && firstPayTestMode() ? "firstpay_test" : provider;
}

/**
 * 실제로 청구되는 결제가 열려 있는지(countsAsRealPayment와 같은 기준). 퍼스트페이 개발계나 운영의 모의 결제만 있는 동안에는 false라,
 * 운영자의 유료 크라운 지급과 제작자의 현금 정산 신청을 막는다.
 */
export function realPaymentsOpen() {
  const provider = paymentProvider();
  return provider !== "none" && countsAsRealPayment(orderProviderValue(provider));
}

const FIRSTPAY_ORDER_PROVIDERS = new Set(["firstpay", "firstpay_test"]);

/**
 * 승인을 맡은 요청(인증 거래번호로 주문을 선점)이 이 시간 안에 끝나지 않으면 함수 시간 초과·중단으로 멈춘 것으로 본다.
 * returnUrl 라우트의 maxDuration(120초)보다 넉넉하게 잡는다.
 */
const FIRSTPAY_STALE_CLAIM_MS = 5 * 60_000;

export function findChargeProduct(id: string) {
  return CHARGE_PRODUCTS.find((p) => p.id === id);
}

const giftOrderName = (base: number, gift: number) => `${POINT_NAME} ${base.toLocaleString()} (+선물 ${gift.toLocaleString()})`;

function describe(kind: OrderKind, productId: string) {
  if (kind === "charge") {
    const p = findChargeProduct(productId);
    if (!p) return null;
    const name = `${POINT_NAME} ${p.amount.toLocaleString()}${p.bonus ? ` (+${p.bonus.toLocaleString()})` : ""}`;
    return { name, price: p.price };
  }
  const p = findPassProduct(productId);
  return p?.onSale ? { name: p.name, price: p.price } : null;
}

export class PaymentError extends Error {}

export const ADULT_CHECK_REQUIRED = "만 19세 이상만 이용할 수 있는 결제수단이에요. 결제 확인 창에서 휴대폰으로 성인 인증을 먼저 해 주세요.";

/** 인증까지 마쳤지만 고른 혜택을 다른 결제가 먼저 쓴 주문. 승인을 요청하지 않아 청구되지 않는다. */
export const GIFT_TAKEN = "고른 충전 혜택을 다른 결제에 먼저 썼어요. 이번 결제는 승인하지 않아 청구되지 않았어요. 상품과 혜택을 다시 확인해 주세요";

/** 오늘(한국 시간) 토스로 더 충전할 수 있는 금액. 결과 미확인 건도 합산하고, 테스트와 실결제는 따로 센다. */
export async function tossChargeLeft(userId: string, provider: "toss" | "toss_test", tx: Executor = db) {
  const today = new Date(kstDay() + "T00:00:00+09:00");
  const [row] = await tx.select({ total: sum(orders.amount) }).from(orders).where(and(
    eq(orders.userId, userId), eq(orders.provider, provider), eq(orders.kind, "charge"),
    or(
      and(eq(orders.status, "paid"), gte(orders.paidAt, today)),
      and(eq(orders.status, "pending"), isNotNull(orders.paymentKey)),
    ),
  ));
  return Math.max(0, TOSS_CHARGE_LIMIT - 1 - Number(row?.total ?? 0));
}

/** 한도는 승인 직전 사용자 행을 잠근 상태에서 다시 검사한다. */
export async function checkTossChargeLimit(userId: string, amount: number, provider: "toss" | "toss_test", tx: Executor = db) {
  if (amount > await tossChargeLeft(userId, provider, tx)) {
    throw new PaymentError(provider === "toss"
      ? "이 결제수단은 승인 확인 중인 금액을 포함해 하루 5만 원 미만까지 충전할 수 있어요. 카드로 결제하거나 내일 다시 이용해 주세요."
      : "토스 충전은 승인 확인 중인 금액을 포함해 하루 5만 원 미만까지 가능해요.");
  }
}

/** 대화방 검증을 통과한 단건 주문. 같은 확인 요청은 주문 번호도 같다. giftCode는 이번 결제에 쓰기로 고른 혜택이다. */
export type RoomOrder = { roomId: string; orderId: string; giftCode: string | null };

/** 상점 확인창이 본 조건의 지문. gift는 쓸 수 있는 혜택이며, 쓸지 아껴 둘지는 따로 받는다. 결제 금액·지급은 계속 서버 정의로만 결정한다. */
export function storeChargeRevision(
  userId: string, provider: PaymentProvider, product: ChargeProduct, gift: ChargeGift | null, rate: number, day: string,
) {
  const gateway = provider === "none" ? provider : orderProviderValue(provider);
  return createHash("sha256").update(JSON.stringify(["store-charge:v2", userId, gateway, product,
    gift, rate, day])).digest("base64url");
}

/** 서버가 고른 결제수단과 그 결제사(lib/pay-routing.ts). 없으면 기본 결제사의 카드 결제다. */
export type PaySelection = { gateway: PayGateway; method: PayMethod };

/** 주문에 적을 결제 환경. 테스트 환경의 회원이 다른 결제사의 실결제로 넘어가거나 그 반대가 되지 않게 한다. */
function selectedOrderProvider(provider: Exclude<PaymentProvider, "none">, pay?: PaySelection) {
  // 퍼스트페이 개발계의 간편결제는 테스트여도 실제로 출금될 수 있어 운영계에서만 받는다.
  const testCharge = pay?.gateway === "firstpay" && pay.method !== "card" && firstPayTestMode();
  if (!pay || (pay.gateway === provider && !testCharge)) return orderProviderValue(provider);
  if (pay.gateway === "toss" && provider === "firstpay" && realPaymentsOpen() && tossLiveConfig()) return "toss";
  throw new PaymentError("지금은 이 결제수단을 이용할 수 없어요. 다른 결제수단을 골라 주세요.");
}

/**
 * 주문의 선택값. 서로 다른 뜻의 값이 자리만 바뀌어 들어가지 않게 이름으로 받는다.
 * useGift: 확인 창에서 충전 2배 혜택을 '이번 결제에 쓰기'로 골랐는지. 고르지 않은 충전은 '아껴두기'로 적는다.
 * pay: 기본 결제사의 카드가 아닌 수단을 골랐을 때만 넣는다.
 */
export type OrderOptions = { auto?: boolean; room?: RoomOrder; storeRevision?: string; useGift?: boolean; pay?: PaySelection };

/** 서버가 선택한 결제사가 호출 경로와 일치해야 주문을 만든다. */
export async function createOrder(buyer: Buyer, kind: OrderKind, productId: string, expected: Exclude<PaymentProvider, "none">, options: OrderOptions = {}) {
  const { auto = false, room, storeRevision, useGift = false, pay } = options;
  const provider = paymentProviderFor(buyer);
  if (provider !== expected || (auto && (provider === "toss" || pay))) throw new PaymentError("현재 결제를 이용할 수 없어요");
  const userId = buyer.id;
  const info = describe(kind, productId);
  if (!info) throw new PaymentError("존재하지 않는 상품입니다");
  const orderProvider = selectedOrderProvider(provider, pay);
  // 토스 결제는 성인 인증을 마친 회원만 한다. 화면을 거치지 않은 요청도 주문을 만들기 전에 멈춘다.
  if (isTossOrder(orderProvider) && !isAdultVerificationValid(buyer.adultVerifiedAt)) throw new PaymentError(ADULT_CHECK_REQUIRED);
  if (kind === "charge" && (orderProvider === "toss" || orderProvider === "toss_test")) await checkTossChargeLimit(userId, info.price, orderProvider);
  const product = kind === "charge" ? findChargeProduct(productId) : undefined;
  const rate = storeRevision !== undefined ? await expectedStepUp(userId, provider) : 0;
  const now = new Date();
  // 자동 충전은 확인 창이 없어 혜택을 고를 수 없다. 쿠폰은 다음 결제를 위해 남긴다.
  const gift = product && !auto ? await usableChargeGift(userId, now) : null;
  if (storeRevision !== undefined && (auto || room || !product ||
    storeRevision !== storeChargeRevision(userId, provider, product, gift, rate, kstDay(now)))) {
    throw new PaymentError("계정이나 충전 조건이 바뀌었어요. 금액과 혜택을 다시 확인해 주세요.");
  }
  if (room && (auto || !product || (room.giftCode !== null && gift?.code !== room.giftCode))) {
    throw new PaymentError("상품 조건이 바뀌었어요. 다시 확인해 주세요.");
  }
  const wanted = room ? room.giftCode !== null : useGift;
  const present = product && wanted ? chargeQuote(product, gift, 0).present : 0;
  if (wanted && !present) throw new PaymentError("이번 충전에 쓸 수 있는 혜택이 바뀌었어요. 다시 확인해 주세요.");
  const chargeGift = !product ? null : present ? gift!.code : GIFT_KEPT;
  if (present && await chargeGiftTaken({ id: "", userId, chargeGift })) {
    throw new PaymentError("앞선 결제의 승인 결과를 확인하고 있어 혜택을 잠시 쓸 수 없어요. 결제 내역을 확인하거나 이번에는 아껴 두고 결제해 주세요.");
  }
  // 2배 혜택을 쓰는 주문은 상품 보너스 대신 선물이 붙으므로 주문 이름도 그렇게 적는다.
  if (product && present) info.name = giftOrderName(product.amount, present);
  const [order] = await db
    .insert(orders)
    .values({
      id: room?.orderId ?? `ord_${nanoid(24)}`,
      roomId: room?.roomId,
      userId,
      kind,
      productId,
      orderName: info.name,
      amount: info.price,
      provider: orderProvider,
      // 승인 전에도 어떤 수단에서 멈추거나 실패했는지 셀 수 있게 고른 수단을 적어 둔다. 승인되면 실제 수단으로 바뀐다.
      method: pay && PAY_METHOD_LABEL[pay.method],
      auto,
      chargeGift,
    })
    .onConflictDoNothing({ target: orders.id })
    .returning();
  if (!order) throw new PaymentError("이미 접수한 주문이에요. 결제 내역을 확인해 주세요.");
  return order;
}

/**
 * 결제가 끝난 주문의 상품을 지급한다. 이미 지급했으면 아무것도 하지 않는다(멱등).
 * 상태 전환(pending → paid)과 지급을 한 트랜잭션으로 묶어, 지급이 실패하면 주문도 pending으로 남아 다시 처리할 수 있다.
 */
export async function fulfillOrder(orderId: string, payment: { paymentKey?: string; method?: string } = {}) {
  // 운영 설정은 트랜잭션 밖에서 읽는다(트랜잭션 안에서 다른 연결을 쓰면 연결이 하나인 PGlite에서 멈춘다).
  const { stepUpRates } = await rewardSettings();
  const result = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(orders)
      .set({ status: "paid", paidAt: new Date(), paymentKey: payment.paymentKey, method: payment.method })
      // 스토어 주문은 검증한 원거래와 동결한 권리로만 처리한다.
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending"),
        inArray(orders.provider, [...WEB_ORDER_PROVIDERS])))
      .returning();
    if (!claimed) return null;
    const userId = claimed.userId;
    // 탈퇴한 사용자의 주문(연결이 끊긴 주문)은 지급하지 않는다.
    if (!userId) return { order: claimed, gift: null };

    if (claimed.kind === "charge") {
      const product = findChargeProduct(claimed.productId);
      if (!product) throw new PaymentError("상품 정보를 찾을 수 없습니다");
      // 청구되지 않은 테스트 결제(토스 심사·퍼스트페이 개발계·운영 모의 결제)는 개발용으로 넣어 후원·제작자 수익·정산에 들어가지 않게 한다.
      const real = countsAsRealPayment(claimed.provider);
      // 주문에 적힌 선택만 따른다. 승인 직전 확인을 거치지 않은 주문이 겹쳐 혜택을 못 쓴 경우 실제 지급 내역으로 이름도 맞춘다.
      const gift = await claimChargeGift(tx, claimed, product);
      if (!gift && claimed.chargeGift && claimed.chargeGift !== GIFT_KEPT) console.error("[charge-gift] 고른 혜택을 지급하지 못함", claimed.id);
      const orderName = gift
        ? giftOrderName(product.amount, gift.amount)
        : claimed.orderName.includes("(+선물 ") ? describe("charge", product.id)!.name : claimed.orderName;
      if (claimed.orderName !== orderName) {
        await tx.update(orders).set({ orderName }).where(eq(orders.id, claimed.id));
        claimed.orderName = orderName;
      }
      if (real) {
        await grantPoints(userId, product.amount, "charge", `${claimed.orderName} 충전`, { kind: "paid", orderId: claimed.id }, tx);
      } else {
        await grantPoints(userId, product.amount, "charge", `${claimed.orderName} 충전 (테스트 결제)`, { kind: "dev", expiresInDays: null, orderId: claimed.id }, tx);
      }
      // 선물은 상품·스텝업 보너스를 대신하며 25% 상한 계산용 orders.bonusAmount와 별도로 기록한다.
      if (gift) {
        await grantPoints(userId, gift.amount, "coupon", `${gift.title} (충전 2배)`, {
          kind: real ? "bonus" : "dev", expiresInDays: gift.bonusDays, rewardOrderId: claimed.id,
        }, tx);
        return { order: claimed, gift };
      }
      const bonusOpts = { kind: "bonus" as const, expiresInDays: null, orderId: claimed.id };
      if (product.bonus > 0) {
        await grantPoints(userId, product.bonus, "charge", `충전 보너스 ${product.bonus.toLocaleString()}${POINT_NAME}`, bonusOpts, tx);
      }
      const stepUp = await chargeStepUp(tx, userId, claimed, product.bonus, real ? stepUpRates : []);
      if (stepUp.bonus > 0) {
        await grantPoints(userId, stepUp.bonus, "charge", `충전 스텝업 (이달 ${stepUp.nth}번째 충전, +${stepUp.rate}%)`, bonusOpts, tx);
      }
      const bonusAmount = product.bonus + stepUp.bonus;
      if (bonusAmount > 0) await tx.update(orders).set({ bonusAmount }).where(eq(orders.id, claimed.id));
    } else {
      await grantPass(userId, claimed.productId, claimed.id, tx);
    }
    return { order: claimed, gift: null };
  });
  if (!result) return null;
  const { order, gift: given } = result;
  if (!order.userId) return order;
  if (countsAsRealPayment(order.provider)) {
    // 초대 보상은 결제 지급과 따로 처리한다(실패해도 결제는 끝났고, 다음 결제 때 다시 시도한다).
    await rewardReferralOnPayment(order.userId, order.id).catch((err) => console.error("[referral:payment]", order.id, err));
    await rewardFanOnPayment(order.userId, order).catch((err) => console.error("[fan:payment]", order.id, err));
    // 아른 클럽 등급은 결제하면 바로 오른다(lib/club.ts).
    await refreshClubTier(order.userId).catch((err) => console.error("[club:payment]", order.id, err));
  }
  if (given) {
    await notify(order.userId, {
      type: "reward",
      title: `${given.title} ${given.amount.toLocaleString()}${POINT_NAME}이 들어왔어요`,
      body: `${given.bonusDays}일 안에 써 주세요.`,
      href: "/store?tab=history",
    }).catch((err) => console.error("[coupon-gift:notify]", order.id, err));
  }
  await notify(order.userId, {
    type: "system",
    title: order.provider === "toss_test" ? "테스트 결제가 완료됐어요" : order.auto ? "자동 충전이 완료됐어요" : "결제가 완료됐어요",
    body: order.orderName,
    href: order.kind === "pass" ? "/store?tab=pass" : "/store?tab=history&view=orders",
  });
  return order;
}

/**
 * 충전 스텝업(정책안 v2.8 E3): 이달(KST) 몇 번째 충전인지 세어 관리자 설정 비율만큼 보너스를 더한다(꺼져 있으면 0).
 * 상품 보너스와 합쳐 결제 금액의 BONUS_TOTAL_CAP을 넘지 않게 자른다. 같은 트랜잭션에서 세므로 이 주문은 이미 paid다.
 */
async function chargeStepUp(tx: Executor, userId: string, order: Order, productBonus: number, stepUpRates: readonly StepUpRate[]) {
  if (!stepUpRates.length) return { bonus: 0, nth: 0, rate: 0 };
  const nth = await monthlyCharges(tx, userId);
  const rate = stepUpRateFor(nth, stepUpRates);
  return { bonus: stepUpAmount(order.amount, productBonus, rate), nth, rate };
}

async function monthlyCharges(tx: Executor, userId: string) {
  const monthStart = new Date(`${kstDay().slice(0, 7)}-01T00:00:00+09:00`);
  const [row] = await tx.select({ value: count() }).from(orders)
    .where(and(eq(orders.userId, userId), eq(orders.kind, "charge"), realPaidOrder(), gte(orders.paidAt, monthStart)));
  return row?.value ?? 0;
}

/** 예상치이며 실제 단계는 지급 트랜잭션 안에서 다시 계산한다. */
export async function expectedStepUp(userId: string, provider: PaymentProvider) {
  if (provider === "none" || !countsAsRealPayment(orderProviderValue(provider))) return 0;
  const { stepUpRates } = await rewardSettings();
  return stepUpRates.length ? stepUpRateFor((await monthlyCharges(db, userId)) + 1, stepUpRates) : 0;
}

export async function failOrder(orderId: string, userId: string, reason: string, gateway: "toss" | "firstpay") {
  await db
    .update(orders)
    .set({ status: "failed", failReason: reason.slice(0, 300) })
    .where(and(
      eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.status, "pending"),
      isNull(orders.paymentKey), eq(orders.auto, false),
      inArray(orders.provider, gateway === "toss" ? ["toss", "toss_test"] : [...FIRSTPAY_ORDER_PROVIDERS]),
    ));
}

/** 결제사 콜백처럼 로그인 세션이 없는 요청에서 주문을 실패로 표시한다 (대기 중인 주문만) */
async function failPendingOrder(orderId: string, reason: string) {
  await db
    .update(orders)
    .set({ status: "failed", failReason: reason.slice(0, 300) })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending")));
}

/** 퍼스트페이 결제창이 returnUrl로 보낸 인증 결과 (폼 필드) */
export type FirstPayReturn = {
  mxId: string;
  mxIssueNo: string;
  amount: string;
  code: string;
  message: string;
  fdTid: string;
  approvalUrl: string;
};

export type FirstPayResult = { ok: true; orderId: string } | { ok: false; orderId: string | null; code: string; message: string };

/** 대기 중인 퍼스트페이 주문을 실패로 두고 그 결과를 돌려준다 */
async function failFirstPayOrder(orderId: string, code: string, message: string): Promise<FirstPayResult> {
  await failPendingOrder(orderId, `${code}: ${message}`);
  return { ok: false, orderId, code, message };
}

/**
 * 퍼스트페이 returnUrl 처리. 결제창에서 오는 교차 사이트 POST라 로그인 쿠키가 없어 주문번호로 주문을 찾고,
 * 가맹점·금액을 주문과 대조한 뒤 승인한다. 같은 결과가 두 번 와도 한 요청만 승인하도록 fdTid로 주문을 먼저 잡는다.
 * 승인 결과를 모르거나 승인 뒤 지급에 실패하면 망취소해, 돈만 빠져나가고 상품이 없는 일을 막는다.
 */
export async function completeFirstPayReturn(input: FirstPayReturn): Promise<FirstPayResult> {
  const [order] = input.mxIssueNo ? await db.select().from(orders).where(eq(orders.id, input.mxIssueNo)) : [];
  // 자동 충전 주문은 결제창을 거치지 않는다(빌키 승인).
  if (!order || !FIRSTPAY_ORDER_PROVIDERS.has(order.provider) || order.auto) {
    return { ok: false, orderId: null, code: "ORDER_NOT_FOUND", message: "주문을 찾을 수 없어요" };
  }
  if (order.status === "paid") return { ok: true, orderId: order.id };
  if (order.status !== "pending") {
    return { ok: false, orderId: order.id, code: "ORDER_CLOSED", message: order.failReason ?? "이미 끝난 주문이에요" };
  }
  if (input.code !== "0000") return failFirstPayOrder(order.id, input.code || "AUTH_FAILED", input.message || "결제 인증을 마치지 못했어요");
  if (input.mxId !== firstPayConfig()?.mxId || !input.fdTid) return failFirstPayOrder(order.id, "INVALID_RESULT", "결제 정보가 올바르지 않아요");
  if (Number(input.amount) !== order.amount) return failFirstPayOrder(order.id, "AMOUNT_MISMATCH", "결제 금액이 주문과 달라요");

  // 이 요청이 승인을 맡는다: 아직 아무도 잡지 않은 대기 주문에 인증 거래번호를 적는다.
  // 고른 2배 혜택을 다른 결제가 먼저 쓰거나 잡았으면 승인하지 않는다. 같은 계정의 승인 선점은 사용자 행 잠금으로 줄을 세운다.
  const claimed = await db.transaction(async (tx) => {
    if (order.userId) await tx.select({ id: user.id }).from(user).where(eq(user.id, order.userId)).for("update");
    // 이미 승인을 맡은 주문을 갱신하려고 기다리면 지급 중인 요청과 잠금 순서가 엇갈리므로 먼저 읽는다.
    const [open] = await tx.select({ id: orders.id }).from(orders)
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), isNull(orders.paymentKey)));
    if (!open) return null;
    if (await chargeGiftTaken(order, tx)) return "taken";
    const [saved] = await tx
      .update(orders)
      .set({ paymentKey: input.fdTid })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), isNull(orders.paymentKey)))
      .returning({ id: orders.id });
    return saved ?? null;
  });
  if (claimed === "taken") return failFirstPayOrder(order.id, "GIFT_TAKEN", GIFT_TAKEN);
  if (!claimed) {
    const [current] = await db.select().from(orders).where(eq(orders.id, order.id));
    if (current?.status === "paid") return { ok: true, orderId: order.id };
    if (current && (await recoverStaleFirstPayOrder(current))) {
      return { ok: false, orderId: order.id, code: "APPROVAL_INTERRUPTED", message: "결제 처리가 중단돼 결제를 취소했어요. 다시 시도해 주세요" };
    }
    return { ok: false, orderId: order.id, code: "PROCESSING", message: "결제를 확인하는 중이에요. 잠시 뒤 결제 내역에서 확인해 주세요" };
  }

  const approval = await approveFirstPay({ approvalUrl: input.approvalUrl, mxIssueNo: order.id, fdTid: input.fdTid, method: order.method }).catch((err: unknown) => {
    console.error("[firstpay:approve]", err);
    return null;
  });
  return settleFirstPayApproval(order, approval);
}

/**
 * 승인 결과를 주문에 반영한다(결제창·정기결제 공통). 승인 결과를 모르거나, 승인 금액·주문번호가 다르거나, 승인 뒤 지급에 실패하면
 * 취소해(netCancel) 돈만 빠져나가고 상품이 없는 일을 막는다. approval이 null이면 응답을 받지 못한 것이다.
 */
async function settleFirstPayApproval(order: Order, approval: FirstPayApproval | null): Promise<FirstPayResult> {
  if (!approval || approval.status === "unknown") {
    // 승인됐는지 알 수 없다(응답 없음·거래 결과 누락): 승인됐을 수 있으니 취소한다.
    await netCancel(order, undefined, approval ? `승인 결과 불명(${approval.code})` : "승인 응답 없음");
    return failFirstPayOrder(order.id, "APPROVAL_UNKNOWN", "결제 승인 결과를 받지 못해 결제를 취소했어요. 다시 시도해 주세요");
  }
  if (approval.status === "declined") return failFirstPayOrder(order.id, approval.code, approval.message);
  if (approval.mxIssueNo !== order.id || approval.amount !== order.amount) {
    await netCancel(order, approval.tid, "승인 금액·주문번호 불일치");
    return failFirstPayOrder(order.id, "AMOUNT_MISMATCH", "승인 금액이 주문과 달라 결제를 취소했어요");
  }

  try {
    await fulfillOrder(order.id, { paymentKey: approval.tid, method: approval.method });
  } catch (err) {
    console.error("[firstpay:fulfill]", err);
  }
  // 알림 발송 실패처럼 지급 뒤에 난 오류도 있으니, 취소 여부는 실제 주문 상태로 정한다.
  const [after] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, order.id));
  if (after?.status === "paid") return { ok: true, orderId: order.id };
  await netCancel(order, approval.tid, "상품 지급 실패");
  return failFirstPayOrder(order.id, "FULFILL_FAILED", "상품을 지급하지 못해 결제를 취소했어요. 잠시 후 다시 시도해 주세요");
}

/**
 * 승인을 맡은 요청이 끝나지 못하고 멈춘 주문(대기 + 승인 중 + FIRSTPAY_STALE_CLAIM_MS 경과)을 정리한다.
 * 결제창 주문은 인증 거래번호로 선점한 뒤부터, 자동 충전(정기결제) 주문은 만든 순간부터 승인 중이다.
 * 승인됐는지 알 수 없으니 취소한 뒤 실패로 둔다. 같은 결과의 재전송·결과 화면·매일 정기 작업에서 부른다. 정리했으면 true.
 */
export async function recoverStaleFirstPayOrder(order: Order, now = Date.now()) {
  if (order.status !== "pending" || !FIRSTPAY_ORDER_PROVIDERS.has(order.provider) || !(order.paymentKey || order.auto)) return false;
  if (now - order.updatedAt.getTime() < FIRSTPAY_STALE_CLAIM_MS) return false;
  await netCancel(order, undefined, "승인 처리 중단");
  // 취소에 실패했으면 netCancel이 '확인 필요' 사유로 이미 실패 처리했다.
  await failPendingOrder(order.id, `승인 처리 중단: ${order.auto ? "승인 취소" : "망취소"}로 결제를 취소함`);
  return true;
}

/** 매일 정기 작업: 승인 도중 멈춘 퍼스트페이 주문을 모두 정리하고 정리한 수를 돌려준다 */
export async function recoverStaleFirstPayOrders() {
  const stuck = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.status, "pending"),
        inArray(orders.provider, [...FIRSTPAY_ORDER_PROVIDERS]),
        or(isNotNull(orders.paymentKey), eq(orders.auto, true)),
        lt(orders.updatedAt, new Date(Date.now() - FIRSTPAY_STALE_CLAIM_MS)),
      ),
    )
    .limit(100);
  let recovered = 0;
  for (const order of stuck) if (await recoverStaleFirstPayOrder(order)) recovered++;
  return recovered;
}

/**
 * 결제 취소: 결제창 주문은 망취소, 자동 충전(정기결제) 주문은 승인 취소(bill/cancel, 승인이 없었으면 P502 원거래없음).
 * 실패하면 결제사 관리 화면에서 직접 취소해야 하므로 그 사실을 주문 실패 사유에 남긴다.
 */
async function netCancel(order: Order, tid: string | undefined, reason: string) {
  const cancel = order.auto
    ? cancelFirstPayBilling({ orderId: order.id, createdAt: order.createdAt, amount: order.amount })
    : cancelFirstPay({ orderId: order.id, createdAt: order.createdAt, amount: order.amount, tid, net: true, reason, method: order.method });
  const result = await cancel.catch((err: unknown) => ({
    ok: false,
    code: "NO_RESPONSE",
    message: err instanceof Error ? err.message : String(err),
  }));
  if (result.ok) return;
  console.error("[firstpay:net-cancel]", order.id, result.code, result.message);
  await failPendingOrder(order.id, `${reason}: ${order.auto ? "승인 취소" : "망취소"} 실패(${result.code}), 결제사 관리 화면에서 취소 확인 필요`);
}

/** 모의 결제: 주문을 만들자마자 지급한다. */
export async function payMock(buyer: Buyer, kind: OrderKind, productId: string, opts: Omit<OrderOptions, "pay"> = {}): Promise<Order> {
  if (paymentProvider() !== "mock") throw new PaymentError("모의 결제를 쓸 수 없는 환경이에요");
  const order = await createOrder(buyer, kind, productId, "mock", opts);
  return (await fulfillOrder(order.id, { method: "모의 결제" })) ?? order;
}

type AutoRechargeUser = { id: string; name: string; email: string; role: string };

/**
 * 자동 충전: 잔액이 기준 아래로 내려가면 설정한 상품을 충전한다.
 * - 퍼스트페이: 등록한 카드의 정기결제 빌키로 승인한다(고객 인증 없음). 운영 빌드의 개발계는 관리자·테스트 계정만(paymentProviderFor).
 * - 모의 결제: 결제 없이 바로 지급한다.
 * 동시에 끝난 답변들이 함께 결제하지 않도록, 마지막 시도 시각을 조건부로 먼저 적은 요청 하나만 결제한다.
 * 실패하면 알림으로 알리고, AUTO_RECHARGE_MAX_FAILS번 연속 실패하면 끈다.
 */
export async function maybeAutoRecharge(user: AutoRechargeUser, balance: number) {
  const provider = paymentProviderFor(user);
  if (provider !== "firstpay" && provider !== "mock") return;
  const card = provider === "firstpay" ? await getActiveBillingCard(user.id) : null;
  if (provider === "firstpay" && !card) return;
  const [setting] = await db
    .update(autoRecharges)
    .set({ lastChargedAt: new Date() })
    .where(
      and(
        eq(autoRecharges.userId, user.id),
        eq(autoRecharges.enabled, true),
        gt(autoRecharges.threshold, balance),
        or(isNull(autoRecharges.lastChargedAt), lt(autoRecharges.lastChargedAt, new Date(Date.now() - AUTO_RECHARGE_INTERVAL_MS))),
      ),
    )
    .returning();
  if (!setting) return;

  let result: FirstPayResult;
  try {
    result = card
      ? await payWithBillingCard(user, card.billKey, setting.productId)
      : { ok: true, orderId: (await payMock(user, "charge", setting.productId, { auto: true })).id };
  } catch (err) {
    console.error("[auto-recharge]", err);
    result = {
      ok: false,
      orderId: null,
      code: "SERVER_ERROR",
      message: err instanceof PaymentError ? err.message : "결제를 처리하지 못했어요",
    };
  }
  if (result.ok) {
    await db.update(autoRecharges).set({ failCount: 0 }).where(eq(autoRecharges.userId, user.id));
    return;
  }
  const failCount = setting.failCount + 1;
  const stillOn = failCount < AUTO_RECHARGE_MAX_FAILS;
  await db.update(autoRecharges).set({ failCount, enabled: stillOn }).where(eq(autoRecharges.userId, user.id));
  await notify(user.id, {
    type: "system",
    title: stillOn ? "자동 충전 결제에 실패했어요" : "자동 충전을 껐어요",
    body: stillOn
      ? `${result.message} (${result.code})`
      : `${AUTO_RECHARGE_MAX_FAILS}번 연속 결제에 실패해 자동 충전을 껐어요. 카드를 확인한 뒤 다시 켜 주세요. 마지막 실패: ${result.message} (${result.code})`,
    href: "/store#auto-recharge",
  });
}

/**
 * 자동 충전 결제: 등록한 카드의 빌키로 승인한다. 결제창이 없으니 주문을 만든 순간부터 승인 중으로 보아,
 * 함수가 승인 도중 멈추면 매일 정기 작업이 승인 취소로 정리한다(recoverStaleFirstPayOrder).
 */
async function payWithBillingCard(user: AutoRechargeUser, billKey: string, productId: string): Promise<FirstPayResult> {
  const order = await createOrder(user, "charge", productId, "firstpay", { auto: true });
  const approval = await approveFirstPayBilling({
    orderId: order.id,
    createdAt: order.createdAt,
    amount: order.amount,
    billKey,
    orderName: order.orderName,
    custName: user.name,
    email: user.email,
  }).catch((err: unknown) => {
    console.error("[firstpay:bill-approve]", err);
    return null;
  });
  return settleFirstPayApproval(order, approval);
}
