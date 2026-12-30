import { ordinaryRoom } from "@/lib/chat/room-mode";
import "server-only";
import { createHash, createHmac } from "node:crypto";
import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db, inReview } from "@/db";
import { aiModels, characters, chatRooms, checkIns, orders, rateLimits, user, userNotes, type Order } from "@/db/schema";
import { notBlockedWork } from "@/lib/access/blocks";
import { messageCost } from "@/lib/chat/pricing";
import { canUseEarlyModel } from "@/lib/club";
import { CHARGE_PRODUCTS, type OutputMultiplier, type ThinkingEffort } from "@/lib/config";
import { publicChargeGift, usableChargeGift, type ChargeGift } from "@/lib/coupon-gifts";
import { freeReplies } from "@/lib/free-replies";
import { mailEnabled } from "@/lib/mail";
import { chatOutputSettings, isOutputMultiplier, isThinkingEffort } from "@/lib/model-output";
import { isSuspended } from "@/lib/moderation";
import { activePasses } from "@/lib/passes";
import { REAL_ORDER_PROVIDERS, TEST_ORDER_PROVIDERS, WEB_ORDER_PROVIDERS } from "@/lib/payment-types";
import { expectedStepUp, firstPayTestMode, paymentProviderFor, PaymentError, type RoomOrder } from "@/lib/payments";
import { kstDay, shiftDay, spendableSummary } from "@/lib/points";
import { characterAccess } from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";
import { attendanceRules } from "@/lib/settings";

/** 방 접근·결제 자격은 서버에서 매번 확인한다. 메시지와 노트 본문은 조회하지 않는다. */
export async function checkoutRoom(current: CurrentUser, roomId: string) {
  if (inReview() || isSuspended(current) || !z.uuid().safeParse(roomId).success) return null;
  const [room] = await db.select({
    id: chatRooms.id,
    memoryChunks: chatRooms.memoryChunks,
    detailedMemory: chatRooms.detailedMemory,
    extended: userNotes.extended,
    characterId: characters.id,
    nonCommercial: characters.nonCommercial,
    creatorId: characters.creatorId,
    status: characters.status,
    reviewStatus: characters.reviewStatus,
    visibility: characters.visibility,
    isAdult: characters.isAdult,
    moderation: characters.moderation,
    chatSettings: characters.chatSettings,
  }).from(chatRooms)
    .innerJoin(characters, eq(chatRooms.characterId, characters.id))
    .leftJoin(userNotes, and(eq(userNotes.id, chatRooms.userNoteId), eq(userNotes.userId, current.id)))
    .where(and(ordinaryRoom, eq(chatRooms.id, roomId), eq(chatRooms.userId, current.id), notBlockedWork(current.id)));
  return room && characterAccess(room, current) === "ok" ? room : null;
}
type WalletRoom = NonNullable<Awaited<ReturnType<typeof checkoutRoom>>>;

/** 앱의 구매 수단이나 테스트 대화, 유료분을 못 쓰는 방에는 웹 결제창을 열지 않는다. */
function canCharge(current: CurrentUser, room: WalletRoom) {
  return !room.nonCommercial && room.creatorId !== current.id && room.status === "published"
    && room.reviewStatus === "approved" && room.moderation !== "violated";
}

export async function roomBalance(userId: string, characterId: string, bonusOnly: boolean, now = new Date()) {
  const day = kstDay(now);
  const [available, passes, [account], [free], rules, [paid]] = await Promise.all([
    spendableSummary(userId, { characterId, bonusOnly }),
    activePasses(userId, now),
    db.select({ points: user.points, verified: user.emailVerified, checked: checkIns.day })
      .from(user)
      .leftJoin(checkIns, and(eq(checkIns.userId, user.id), eq(checkIns.day, day)))
      .where(eq(user.id, userId)),
    db.select({ count: rateLimits.count }).from(rateLimits)
      .where(and(eq(rateLimits.key, `free:${userId}:${day}`), gt(rateLimits.resetAt, now))),
    attendanceRules(day),
    db.select({ id: orders.id }).from(orders)
      .where(and(eq(orders.userId, userId), isNotNull(orders.paidAt), gt(orders.amount, orders.refundedAmount), inArray(orders.provider, [...REAL_ORDER_PROVIDERS])))
      .limit(1),
  ]);
  const attendance: "done" | "verify" | "ready" = account?.checked ? "done" : mailEnabled() && !account?.verified ? "verify" : "ready";
  // 출석 무료 답변: 이미 출석했거나, 지금 보내는 대화가 출석이 되는 계정이면 바로 쓸 수 있다.
  const freeReply = await freeReplies(userId, day, rules.free, attendance === "done" || (rules.byChat && attendance === "ready"), now);
  const nextDayAt = new Date(`${shiftDay(day, 1)}T00:00:00+09:00`).getTime();
  const refreshAt = Math.min(
    nextDayAt,
    available.expires ?? Infinity,
    ...passes.map(p => (p.startsAt > now ? p.startsAt : p.expiresAt).getTime()),
  );
  return {
    attendance,
    /** 지금 대화를 보내면 출석으로 인정돼 출석 보상이 먼저 들어온다 */
    attendByChat: rules.byChat && attendance === "ready",
    /** 대화 출석을 운영한다(내일도 첫 대화가 출석이 된다) */
    chatAttend: rules.byChat,
    /** 다음 KST 자정. 출석과 무료 답변이 다시 열리는 시각 */
    nextDayAt,
    /** 실제로 결제한 적이 있다(전액 환불·시험 결제 제외). 잔액이 모자랄 때 충전 상품을 무료 방법보다 먼저 보여 준다 */
    paidBefore: !!paid,
    points: account?.points ?? 0, spendable: available.value, freeUsed: free?.count ?? 0, freeReply, refreshAt,
    passes: passes.filter(p => p.startsAt <= now).map(p => ({ kind: p.kind, expiresAt: p.expiresAt.toISOString() })),
  };
}
export type RoomBalance = Awaited<ReturnType<typeof roomBalance>>;

function terms(gift: ChargeGift | null) {
  if (!gift) return null;
  const { title, theme, bonusDays, maxBonus, endsAt, products } = gift;
  return { title, theme, bonusDays, maxBonus, endsAt, products };
}

export async function roomOffer(current: CurrentUser, room: WalletRoom, now = new Date()) {
  // 지정 심사 계정의 토스 SDK는 대화 본문이 없는 상점에서만 실행한다. KPN으로 우회하지 않는다.
  const selected = canCharge(current, room) ? paymentProviderFor(current) : "none";
  const reviewStore = selected === "toss";
  const provider = selected === "toss" ? "none" : selected;
  const verificationRequired = mailEnabled();
  const needsVerify = verificationRequired && !current.emailVerified;
  const [gift, rate, [check]] = await Promise.all([
    provider !== "none" ? usableChargeGift(current.id, now) : null,
    expectedStepUp(current.id, provider),
    db.select({ day: checkIns.day }).from(checkIns).where(and(eq(checkIns.userId, current.id), eq(checkIns.day, kstDay(now)))),
  ]);
  // 인증 전에는 공개 행사 설명만 내려주고, 등록 권한은 인증 후 다시 확인한다.
  const campaign = provider !== "none" && !gift ? await publicChargeGift(now, current.id) : null;
  const test = reviewStore || provider === "mock" || (provider === "firstpay" && firstPayTestMode());
  const products = provider === "none" ? [] : CHARGE_PRODUCTS;
  const day = kstDay(now);
  // 공개되지 않은 등록 코드 자체는 브라우저로 넘기지 않는다.
  const revision = digest([current.id, room.id, provider, test, products, gift, rate, day]);
  return {
    giftCode: gift?.code ?? null,
    info: {
      provider, products, day, test, rate, revision, reviewStore,
      gift: terms(gift), eligible: needsVerify ? null : terms(campaign), verifyGift: needsVerify ? terms(campaign) : null,
      checked: !!check, needsVerify, verificationRequired,
    },
  };
}
export type RoomOffer = Awaited<ReturnType<typeof roomOffer>>["info"];

/** 채팅 설정에서 고른 출력량·생각 (기기에만 저장된다). 없으면 서버도 작품 권장값으로 계산한다 */
const outputSchema = z.object({
  outputMultiplier: z.custom<OutputMultiplier>(isOutputMultiplier).optional(),
  thinkingEffort: z.custom<ThinkingEffort>(isThinkingEffort).optional(),
});
export type RoomOutput = z.infer<typeof outputSchema>;

export const checkoutSchema = outputSchema.extend({
  roomId: z.uuid(),
  modelId: z.string().min(1).max(256),
  fixed: z.number().int().positive(),
  spendable: z.number().int().nonnegative(),
  revision: z.string().length(43),
  attempt: z.uuid(),
  agreed: z.literal(true),
});
export type CheckoutRequest = z.infer<typeof checkoutSchema>;

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("base64url");
}

/** 상점에서 횟수를 보여줄 때와 주문 직전에 대화와 같은 방식으로 1회 차감액을 계산한다. 출석 무료 답변은 빼지 않는다(충전한 크라운으로 받는 횟수다). */
async function roomQuote(current: CurrentUser, room: WalletRoom, modelId: string, output: RoomOutput) {
  const [[model], balance, { info, giftCode }] = await Promise.all([
    db.select().from(aiModels).where(and(eq(aiModels.id, modelId), eq(aiModels.enabled, true))),
    roomBalance(current.id, room.characterId, room.nonCommercial),
    roomOffer(current, room),
  ]);
  const pass = (kind: string) => balance.passes.some(p => p.kind === kind);
  if (!model || !canUseEarlyModel(model, current.clubTier)) return null;
  const cost = messageCost({
    model, unlimitedPass: pass("unlimited"),
    ...chatOutputSettings({ model, settings: room.chatSettings, requested: { multiplier: output.outputMultiplier, thinking: output.thinkingEffort } }),
    noteExtended: !!room.extended, memoryChunks: room.detailedMemory && pass("memory_plus") ? room.memoryChunks : 0,
  });
  return { model: { id: model.id, name: model.name }, balance, cost, info, giftCode };
}

export async function storeRoomQuote(current: CurrentUser, roomId: string, modelId: string, requested: RoomOutput = {}) {
  const output = outputSchema.safeParse(requested);
  if (!output.success || !checkoutSchema.shape.modelId.safeParse(modelId).success) return null;
  const room = await checkoutRoom(current, roomId);
  if (!room || !canCharge(current, room)) return null;
  const quote = await roomQuote(current, room, modelId, output.data);
  if (!quote || !quote.info.products.length || quote.cost.total <= 0) return null;
  // 비공개 쿠폰 코드와 결제용 키는 이 응답에 넣지 않는다.
  return { model: quote.model, balance: quote.balance, cost: quote.cost, offer: quote.info };
}

/**
 * 상품·권한·쿠폰·잔액이 달라졌으면 이전 동의로 결제하지 않는다. 금액·지급은 기존 결제 서버가 결정한다.
 * useGift: 확인 창에서 충전 2배 혜택을 이번 결제에 쓰기로 골랐는지. 브라우저는 쿠폰 코드를 모르므로 선택만 보낸다.
 */
export async function validateRoomOrder(current: CurrentUser, input: CheckoutRequest, kind: string, productId: string, useGift = false): Promise<RoomOrder> {
  const room = await checkoutRoom(current, input.roomId);
  if (!room || kind !== "charge" || !canCharge(current, room)) throw new PaymentError("이 방에서는 충전할 수 없어요.");
  const quote = await roomQuote(current, room, input.modelId, input);
  if (!quote) throw new PaymentError("사용할 수 있는 모델을 다시 확인해 주세요.");
  const { cost, balance, info, giftCode } = quote;
  if (cost.total !== input.fixed || balance.spendable !== input.spendable
    || !info.products.some(p => p.id === productId) || info.revision !== input.revision || (useGift && !giftCode)) {
    throw new PaymentError("잔액이나 상품 조건이 바뀌었어요. 새 정보를 확인한 뒤 다시 선택해 주세요.");
  }
  const key = process.env.BETTER_AUTH_SECRET;
  if (!key) throw new PaymentError("안전하게 복귀할 수 없어요. 잠시 후 다시 시도해 주세요.");
  const id = createHmac("sha256", key).update(JSON.stringify(["room-order:v1", current.id, input.attempt])).digest("base64url").slice(0, 24);
  return { roomId: room.id, orderId: `ord_${id}`, giftCode: useGift ? giftCode : null };
}

/** 해당 회원의 접근 가능한 방이 열렸을 때만 내려주는 기기 내 초안 암호화 키. */
export function readingKey(userId: string, roomId: string) {
  const key = process.env.BETTER_AUTH_SECRET;
  return key ? createHmac("sha256", key).update(JSON.stringify(["room-reading:v1", userId, roomId])).digest("base64") : null;
}

export function checkoutSlot(order: Pick<Order, "id" | "userId" | "roomId">) {
  return digest(["checkout:v1", order.userId, order.roomId, order.id]);
}

/** 주문 소유자와 현재 열 수 있는 방을 모두 대조한다. 임의의 URL이나 쿼리의 방 번호는 쓰지 않는다. */
export async function roomReturnAction(current: CurrentUser, order: Order | null) {
  if (!order?.roomId || order.userId !== current.id || order.kind !== "charge" || order.auto ||
      !WEB_ORDER_PROVIDERS.some(p => p === order.provider) || order.status === "pending" || order.refundedAmount > 0) return null;
  const room = await checkoutRoom(current, order.roomId);
  if (!room) return null;
  // 실패 화면의 쿼리를 바꿔도 취소·실패 분류가 달라지지 않는다.
  const canceled = order.status === "canceled" || /^(9000|9121|PAY_PROCESS_CANCELED|USER_CANCEL)(:|$)/.test(order.failReason ?? "");
  const outcome: "success" | "cancel" | "fail" = order.status === "paid" ? "success" : canceled ? "cancel" : "fail";
  return {
    href: `/chat/${room.id}`, label: "이어서 대화하기", primary: true,
    checkout: { slot: checkoutSlot(order), outcome, test: TEST_ORDER_PROVIDERS.some(p => p === order.provider) } as const,
  };
}
