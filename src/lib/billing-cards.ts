import "server-only";
import { and, eq, isNull, lt, ne, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/db";
import { autoRecharges, billingCards } from "@/db/schema";
import {
  deleteFirstPayBillKey,
  FIRSTPAY_UNKNOWN_BILL_KEY,
  firstPayConfig,
  FirstPayError,
  firstPayIssuerName,
  firstPayMaskedCardNo,
  requestFirstPayBillingWindow,
  verifyFirstPayBillingResult,
  type FirstPayWindow,
} from "@/lib/firstpay";

/*
 * 자동 충전 카드(퍼스트페이 정기결제 빌키) 등록·삭제. 결제는 lib/payments.ts maybeAutoRecharge가 한다.
 * - 등록: 자동결제 동의를 받은 뒤 새 회원번호(custNo)로 pending 행을 만들고 카드 등록 창으로 보낸다. 창이 보내는 결과는
 *   교차 사이트 POST라 로그인 쿠키가 없으므로 회원번호로 행을 찾고, hashData를 검증한 뒤 active로 바꾼다. 쓰던 카드는 removed로 돌린다.
 * - 삭제·교체·탈퇴: removed로 바꿔 더는 결제에 쓰지 않은 뒤, 결제사에서 빌키를 지우고 행을 지운다. 결제사 요청이 실패하면
 *   removed로 남겨 매일 정기 작업이 다시 지운다(purgeRemovedBillingCards).
 * 빌키는 서버에서만 쓰고, 화면에는 카드사·가린 카드번호만 보낸다.
 */

const PROVIDER = "firstpay";

/** 카드 등록 창에서 돌아오지 않은 등록 시도(빌키 없음)는 이 시간이 지나면 지운다 */
const PENDING_TTL_MS = 24 * 3_600_000;

/** 결제에 쓸 카드(빌키 포함, 서버 전용). 지금 가맹점 ID로 발급한 카드만 쓴다 */
export async function getActiveBillingCard(userId: string) {
  const cfg = firstPayConfig();
  if (!cfg) return null;
  const [card] = await db
    .select()
    .from(billingCards)
    .where(
      and(
        eq(billingCards.userId, userId),
        eq(billingCards.status, "active"),
        eq(billingCards.provider, PROVIDER),
        eq(billingCards.mxId, cfg.mxId),
      ),
    );
  return card?.billKey ? { ...card, billKey: card.billKey } : null;
}

/** 카드 등록 시작: 끝나지 않은 이전 등록 시도를 지우고 새 회원번호로 카드 등록 창 URL을 받는다 */
export async function startBillingCardRegistration(user: { id: string; name: string }, returnUrl: string): Promise<FirstPayWindow> {
  const cfg = firstPayConfig();
  if (!cfg) throw new FirstPayError("결제 설정이 없어요");
  await db.delete(billingCards).where(and(eq(billingCards.userId, user.id), eq(billingCards.status, "pending")));
  const custNo = `bk_${nanoid(24)}`;
  await db.insert(billingCards).values({ userId: user.id, provider: PROVIDER, mxId: cfg.mxId, custNo, agreedAt: new Date() });
  try {
    return await requestFirstPayBillingWindow({ custNo, custName: user.name, returnUrl });
  } catch (err) {
    await db.delete(billingCards).where(eq(billingCards.custNo, custNo));
    throw err;
  }
}

/** 카드 등록 창이 returnUrl로 보낸 결과 (폼 필드) */
export type BillingCardReturn = {
  code: string;
  message: string;
  mxId: string;
  custNo: string;
  billKey: string;
  hashData: string;
  issCd: string;
  cardNo: string;
  viewCardNo: string;
  checkYn: string;
};

export type BillingCardResult = { ok: true } | { ok: false; code: string; message: string };

/**
 * 카드 등록 결과 처리. 결제사가 보낸 결과인지 hashData로 확인하고, 회원번호로 찾은 등록 시도를 쓰는 카드로 바꾼다.
 * 같은 결과가 두 번 와도 한 번만 바꾼다. 확인된 빌키인데 맞는 등록 시도가 없으면(다른 창에서 다시 등록함 등) 버린다(discardBillKey).
 */
export async function completeBillingCardReturn(input: BillingCardReturn): Promise<BillingCardResult> {
  if (input.code !== "0000") {
    return { ok: false, code: input.code || "REGISTER_FAILED", message: input.message || "카드를 등록하지 못했어요" };
  }
  const cfg = firstPayConfig();
  if (!cfg || input.mxId !== cfg.mxId || !input.custNo || !input.billKey || !input.hashData || !verifyFirstPayBillingResult(input)) {
    return { ok: false, code: "INVALID_RESULT", message: "카드 등록 정보가 올바르지 않아요. 다시 등록해 주세요" };
  }
  const notFound = async () => {
    await discardBillKey(input);
    return { ok: false as const, code: "REGISTRATION_NOT_FOUND", message: "카드 등록 요청을 찾을 수 없어요. 다시 등록해 주세요" };
  };

  const [row] = await db.select().from(billingCards).where(eq(billingCards.custNo, input.custNo));
  if (row?.status === "active" && row.billKey === input.billKey) return { ok: true };
  const userId = row?.userId;
  if (!row || !userId || row.status !== "pending") return notFound();

  const activated = await db.transaction(async (tx) => {
    // 같은 결과가 동시에 와도 한 요청만 바꾸도록 등록 시도 행을 잠근다.
    const [locked] = await tx.select({ status: billingCards.status }).from(billingCards).where(eq(billingCards.id, row.id)).for("update");
    if (locked?.status !== "pending") return false;
    // 쓰던 카드는 결제에 쓰지 않게 먼저 돌린다(사용자당 쓰는 카드는 1장). 빌키는 아래에서 결제사에 삭제를 요청한다.
    await tx
      .update(billingCards)
      .set({ status: "removed" })
      .where(and(eq(billingCards.userId, userId), eq(billingCards.status, "active"), ne(billingCards.id, row.id)));
    await tx
      .update(billingCards)
      .set({
        status: "active",
        billKey: input.billKey,
        issuer: firstPayIssuerName(input.issCd),
        cardNo: firstPayMaskedCardNo(input),
        checkCard: input.checkYn === "Y",
        registeredAt: new Date(),
      })
      .where(eq(billingCards.id, row.id));
    // 새 카드로 바꾸면 이전 카드의 연속 실패 기록은 지운다.
    await tx.update(autoRecharges).set({ failCount: 0 }).where(eq(autoRecharges.userId, userId));
    return true;
  });
  if (!activated) {
    const [current] = await db.select().from(billingCards).where(eq(billingCards.id, row.id));
    if (current?.status === "active" && current.billKey === input.billKey) return { ok: true };
    return notFound();
  }
  await purgeRemovedBillingCards({ userId }).catch((err: unknown) => console.error("[billing:purge]", err));
  return { ok: true };
}

/**
 * 카드 삭제(회원 요청·탈퇴): 쓰는 카드를 removed로 바꾸고 자동 충전을 끈 뒤 결제사에서 빌키를 지운다.
 * 결제사 삭제가 실패해도 카드는 이미 결제에 쓰지 않고, 매일 정기 작업이 다시 지운다.
 */
export async function removeBillingCards(userId: string) {
  await db.transaction(async (tx) => {
    await tx
      .update(billingCards)
      .set({ status: "removed" })
      .where(and(eq(billingCards.userId, userId), eq(billingCards.status, "active")));
    await tx.update(autoRecharges).set({ enabled: false }).where(eq(autoRecharges.userId, userId));
  });
  await purgeRemovedBillingCards({ userId });
}

/**
 * removed 카드(삭제·교체·탈퇴)의 빌키를 결제사에서 지우고 행을 지운다. 탈퇴로 연결이 끊긴 카드와
 * 하루 넘게 돌아오지 않은 등록 시도도 함께 정리한다. 결제사 삭제가 실패한 행은 남겨 다음에 다시 시도한다. 지운 행 수를 돌려준다.
 */
export async function purgeRemovedBillingCards(filter: { userId?: string } = {}) {
  const cfg = firstPayConfig();
  const rows = await db
    .select({ id: billingCards.id, mxId: billingCards.mxId, billKey: billingCards.billKey })
    .from(billingCards)
    .where(
      and(
        filter.userId ? eq(billingCards.userId, filter.userId) : undefined,
        or(
          eq(billingCards.status, "removed"),
          isNull(billingCards.userId),
          and(eq(billingCards.status, "pending"), lt(billingCards.createdAt, new Date(Date.now() - PENDING_TTL_MS))),
        ),
      ),
    )
    .limit(100);
  let purged = 0;
  for (const row of rows) {
    // 지금 가맹점 ID로 발급한 빌키만 결제사에서 지울 수 있다(개발계 테스트 카드는 운영계로 바꾼 뒤 행만 지운다).
    if (row.billKey && cfg && row.mxId === cfg.mxId && !(await deleteBillKey(row.billKey, row.id))) continue;
    await db.delete(billingCards).where(eq(billingCards.id, row.id));
    purged++;
  }
  return purged;
}

/**
 * 맞는 등록 시도가 없는 빌키를 버린다. 결제사 삭제가 실패해도 다시 지울 수 있게 정리 행(removed)을 먼저 남기고,
 * 지우는 데 성공하면 행도 지운다. 남은 행은 매일 정기 작업이 다시 지운다(purgeRemovedBillingCards).
 */
async function discardBillKey(input: { mxId: string; custNo: string; billKey: string }) {
  // 원래 등록 시도 행이 남아 있을 수 있어 회원번호에 표시를 붙여 겹치지 않게 한다. 동의 일시 칸에는 기록 시각을 넣는다.
  const [row] = await db
    .insert(billingCards)
    .values({
      provider: PROVIDER,
      mxId: input.mxId,
      custNo: `${input.custNo}:${nanoid(8)}`,
      status: "removed",
      billKey: input.billKey,
      agreedAt: new Date(),
    })
    .returning({ id: billingCards.id });
  if (await deleteBillKey(input.billKey, row.id)) await db.delete(billingCards).where(eq(billingCards.id, row.id));
}

/** 결제사에서 빌키를 지운다. 이미 없는 빌키도 지운 것으로 본다 */
async function deleteBillKey(billKey: string, label: string) {
  const result = await deleteFirstPayBillKey(billKey).catch((err: unknown) => ({
    ok: false,
    code: "NO_RESPONSE",
    message: err instanceof Error ? err.message : String(err),
  }));
  if (result.ok || result.code === FIRSTPAY_UNKNOWN_BILL_KEY) return true;
  console.error("[billing:delete-bill-key]", label, result.code, result.message);
  return false;
}
