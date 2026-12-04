import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/*
 * 한국결제네트웍스(KPN) 퍼스트페이 결제창 연동 (API 방식 단건 결제, 신용카드).
 * https://developers.firstpay.co.kr/ko/integration/checkout/one-time/api
 * 1. 서버가 결제창 URL을 받아(payments_url) 브라우저를 그 주소로 보낸다.
 * 2. 카드사 인증이 끝나면 결제창이 returnUrl로 결과를 폼 POST한다(code 0000이면 fdTid·approvalUrl 포함).
 * 3. 서버가 approvalUrl로 승인을 요청하고, data.replyCode가 0000이어야 결제가 끝난다(인증 후 24시간 안).
 * 정기결제(빌키, 자동 충전)는 아래 "정기결제" 부분: 카드 등록 창에서 받은 빌키로 인증 없이 승인한다.
 * FIRSTPAY_MX_ID·FIRSTPAY_PASS_KEY가 있으면 켜진다. FIRSTPAY_ENV=product일 때만 운영계(실결제)이고,
 * 그 외에는 개발계(가상 승인, 실제 출금 없음)다. passKey는 서버에서만 쓴다.
 */

const BASE_URL = { develop: "https://dev.firstpay.co.kr", product: "https://pay.firstpay.co.kr" } as const;

/**
 * 결제수단: 신용카드만 연다 (카드사 심사 범위). 신용카드 창에 함께 붙는 간편결제는 끈다:
 * 별도 계약 대상이고, 개발계에서도 토스페이·네이버페이 머니·페이코는 실제로 출금된다.
 */
const PAY_METHOD = "CC";

export type FirstPayConfig = { mxId: string; passKey: string; live: boolean; baseUrl: string };

export function firstPayConfig(): FirstPayConfig | null {
  const mxId = process.env.FIRSTPAY_MX_ID?.trim();
  const passKey = process.env.FIRSTPAY_PASS_KEY?.trim();
  if (!mxId || !passKey) return null;
  const live = process.env.FIRSTPAY_ENV === "product";
  return { mxId, passKey, live, baseUrl: live ? BASE_URL.product : BASE_URL.develop };
}

export class FirstPayError extends Error {}

function config() {
  const cfg = firstPayConfig();
  if (!cfg) throw new FirstPayError("결제 설정이 없어요");
  return cfg;
}

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/** 주문일시(mxIssueDate, 한국 시간 YYYYMMDDHHMMSS). 취소할 때 승인 때와 같은 값을 보내야 해서 주문 생성 시각으로 만든다 */
export function firstPayIssueDate(createdAt: Date) {
  return new Date(createdAt.getTime() + 9 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 14);
}

/** 결제사가 준 주소가 설정한 결제창 서버(개발계·운영계) 것인지. 승인 요청을 엉뚱한 곳으로 보내지 않게 막는다 */
function isFirstPayUrl(value: unknown, cfg: FirstPayConfig): value is string {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).origin === cfg.baseUrl;
  } catch {
    return false;
  }
}

type FirstPayResponse = { code?: string; message?: string; data?: Record<string, unknown> | null };

/** 공통 응답: code는 통신 결과(문서는 200, 결제창 URL 발급은 실제로 0000), 거래 결과는 data.replyCode로 본다 */
const transportOk = (body: FirstPayResponse | null) => String(body?.code) === "200" || body?.code === "0000";

async function post(url: string, payload: Record<string, unknown>, timeoutMs: number): Promise<FirstPayResponse | null> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return (await res.json().catch(() => null)) as FirstPayResponse | null;
}

const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

export type FirstPayWindow = { pcUrl: string; mobileUrl: string };

/** 결제창 URL 발급. 금액·상품명은 서버의 주문 값으로만 넘긴다 */
export async function requestFirstPayWindow(input: {
  orderId: string;
  createdAt: Date;
  orderName: string;
  amount: number;
  returnUrl: string;
  custName?: string;
  email?: string;
}): Promise<FirstPayWindow> {
  const cfg = config();
  const body = await post(
    `${cfg.baseUrl}/payments_url`,
    {
      payMethod: PAY_METHOD,
      mxId: cfg.mxId,
      mxIssueNo: input.orderId,
      mxIssueDate: firstPayIssueDate(input.createdAt),
      orderName: input.orderName.slice(0, 256),
      amount: input.amount,
      custName: input.custName?.slice(0, 64) || undefined,
      email: input.email && input.email.length <= 64 ? input.email : undefined,
      returnUrl: input.returnUrl,
      callHash: sha256(cfg.mxId + input.orderId + input.amount + cfg.passKey),
      lang: "ko",
      simplepayView: false,
      emailView: false,
      escrowView: false,
    },
    15_000,
  );
  const pcUrl = body?.data?.forwardUrl;
  const mobileUrl = body?.data?.forwardMUrl;
  if (!transportOk(body) || !isFirstPayUrl(pcUrl, cfg) || !isFirstPayUrl(mobileUrl, cfg)) {
    throw new FirstPayError(body?.message ? `결제창을 열지 못했어요 (${body.code}: ${body.message})` : "결제창을 열지 못했어요");
  }
  return { pcUrl, mobileUrl };
}

/**
 * 승인 결과. declined는 승인되지 않은 것이 확실한 경우(카드사 거절, 결제창 서버가 요청을 거절한 응답)이고,
 * unknown은 응답이 없거나 통신은 됐는데 거래 결과(replyCode)가 빠져 승인됐는지 알 수 없는 경우다 — 망취소해야 한다.
 */
export type FirstPayApproval =
  | { status: "approved"; tid: string; mxIssueNo: string; amount: number; method: string }
  | { status: "declined"; code: string; message: string }
  | { status: "unknown"; code: string; message: string };

/** 승인 응답 해석 (결제창 승인·정기결제 승인 공통) */
function approvalResult(body: FirstPayResponse | null): FirstPayApproval {
  const data = body?.data ?? null;
  const replyCode = text(data?.replyCode);
  if (!replyCode) {
    // 4xx·업무 오류 코드처럼 결제창 서버가 요청 자체를 거절했으면 승인되지 않았다. 응답이 없거나, 5xx거나,
    // 통신 성공인데 결과만 빠졌으면 승인 여부를 모른다.
    const code = text(body?.code);
    const rejected = body !== null && !transportOk(body) && !code.startsWith("5");
    return { status: rejected ? "declined" : "unknown", code: code || "NO_RESPONSE", message: text(body?.message) || "승인 결과를 받지 못했어요" };
  }
  if (replyCode !== "0000") return { status: "declined", code: replyCode, message: text(data?.replyMessage) || "카드 승인이 거절됐어요" };
  const issuer = text(data?.issName).trim();
  return {
    status: "approved",
    tid: text(data?.tid),
    mxIssueNo: text(data?.mxIssueNo),
    amount: Number(data?.amount),
    method: issuer ? `신용카드 (${issuer})` : "신용카드",
  };
}

/** 승인 요청. approvalUrl은 returnUrl로 받은 값이고 결제창 서버 주소여야 한다 */
export async function approveFirstPay(input: { approvalUrl: string; mxIssueNo: string; fdTid: string }): Promise<FirstPayApproval> {
  const cfg = config();
  const approvalUrl: string = input.approvalUrl;
  if (!isFirstPayUrl(approvalUrl, cfg)) {
    console.error("[firstpay] 결제창 서버가 아닌 승인 주소를 거부했어요", input.approvalUrl.slice(0, 120));
    return { status: "declined", code: "INVALID_APPROVAL_URL", message: "승인 주소가 올바르지 않아요" };
  }
  const body = await post(
    input.approvalUrl,
    { mxId: cfg.mxId, mxIssueNo: input.mxIssueNo, fdTid: input.fdTid, callHash: sha256(cfg.mxId + input.mxIssueNo + cfg.passKey) },
    30_000,
  );
  return approvalResult(body);
}

/**
 * 승인 취소. net=true면 망취소(승인 응답을 못 받았거나 승인 뒤 내부 처리에 실패한 거래)로 보내, 원거래가 있을 때만 취소된다.
 * mxIssueDate는 주문 생성 시각으로 승인 때와 같은 값을 만든다.
 */
export async function cancelFirstPay(input: {
  orderId: string;
  createdAt: Date;
  amount: number;
  tid?: string;
  net?: boolean;
  subOrderNo?: string;
  reason: string;
}) {
  const cfg = config();
  const body = await post(
    `${cfg.baseUrl}/cancel`,
    {
      payMethod: PAY_METHOD,
      mxId: cfg.mxId,
      mxIssueNo: input.orderId,
      mxIssueDate: firstPayIssueDate(input.createdAt),
      amount: input.amount,
      cancelNotice: input.reason.slice(0, 256),
      callHash: sha256(cfg.mxId + input.orderId + input.amount + cfg.passKey),
      tid: input.tid || undefined,
      subOrderNo: input.subOrderNo,
      netCancelFlag: input.net ? "Y" : undefined,
    },
    30_000,
  );
  return replyResult(body);
}

/** 매니저에서 한 취소까지 포함한 결제사의 누적 취소액. 다른 주문이나 불완전한 응답으로 재화를 회수하지 않는다. */
export async function firstPayRefundedAmount(order: { id: string; createdAt: Date; amount: number }) {
  const cfg = config();
  const date = firstPayIssueDate(order.createdAt);
  const body = await post(`${cfg.baseUrl}/api/v1/inquiry/inquiry-overview`, {
    mxId: cfg.mxId, mxIssueNo: order.id, mxIssueDate: date,
    callHash: sha256(cfg.mxId + order.id + date + cfg.passKey),
  }, 15_000);
  const data = body?.data;
  if (!transportOk(body) || !data || (data.replyCode != null && text(data.replyCode) !== "0000") ||
      data.mxId !== cfg.mxId || data.mxIssueNo !== order.id || data.mxIssueDate !== date) {
    console.warn("[firstpay:inquiry] 원거래 확인 실패", order.id, inquiryShape(body, { mxId: data?.mxId === cfg.mxId, mxIssueNo: data?.mxIssueNo === order.id, mxIssueDate: data?.mxIssueDate === date }));
    throw new FirstPayError("퍼스트페이에서 원거래를 확인하지 못했어요. 가맹점과 주문 일시를 확인하세요.");
  }
  // 조회 API의 금액 필드는 모두 선택 항목이다(문서). 게다가 운영계 실응답(2026-12-04)은 취소가 없는 승인 거래를
  // transaction APPROVED, totalAmount 5000, cancelAmount 5000, remainAmount 0으로 돌려줘, 문서(cancelAmount = 누적 취소액,
  // remainAmount = 잔액)와 방향이 반대였다. 방향을 확정하기 전까지 전액 승인·전액 취소는 거래 상태로 판정하고 금액은 두 방향 중
  // 하나와 맞는지만 본다. 부분 취소는 방향에 따라 취소액이 뒤바뀌므로 운영계에서는 판정하지 않는다(관리자 직접 확인으로 넘김).
  const amountField = (value: unknown) => {
    if (value == null || value === "") return null;
    const digits = text(value).replace(/,/g, "").trim();
    return /^\d+$/.test(digits) ? Number(digits) : NaN;
  };
  const fail = (): never => {
    console.warn("[firstpay:inquiry] 금액·상태 대조 실패", order.id, order.amount, cfg.live ? "live" : "develop", inquiryShape(body));
    throw new FirstPayError("퍼스트페이의 주문 금액이나 취소 상태를 대조할 수 없어요.");
  };
  const state = INQUIRY_STATES[text(data.transaction).trim().toUpperCase()];
  const remaining = amountField(data.remainAmount);
  const reported = amountField(data.cancelAmount);
  const total = amountField(data.totalAmount) ?? (remaining !== null && reported !== null ? remaining + reported : amountField(data.amount));
  if (total !== null && total !== order.amount) fail();
  for (const value of [remaining, reported]) if (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > order.amount)) fail();
  if (remaining !== null && reported !== null && remaining + reported !== order.amount) fail();
  // 문서 방향의 누적 취소액과 운영계에서 본 반대 방향의 누적 취소액(금액이 없으면 둘 다 null)
  const documented = reported ?? (remaining !== null ? order.amount - remaining : null);
  const reversed = remaining ?? (reported !== null ? order.amount - reported : null);
  let canceled: number;
  if (state === "APPROVED" || state === "CANCELLED") {
    canceled = state === "APPROVED" ? 0 : order.amount;
    if (documented !== null && documented !== canceled && reversed !== canceled) fail();
  } else if (state === "PARTIAL_CANCELLED" && !cfg.live && documented !== null && documented > 0 && documented < order.amount) {
    // 개발계 부분 취소는 문서 방향으로 읽는다(운영계 방향이 확인되면 같은 규칙으로 맞춘다).
    canceled = documented;
  } else {
    canceled = fail();
  }
  return canceled;
}

/** 조회 응답의 거래 상태. 문서 값(ISSUED·APPROVED·CANCELLED·PARTIAL_CANCELLED·PENDING_APPROVAL)과 같은 뜻의 표기를 맞춘다 */
const INQUIRY_STATES: Record<string, "APPROVED" | "CANCELLED" | "PARTIAL_CANCELLED" | undefined> = {
  APPROVED: "APPROVED",
  APPROVAL: "APPROVED",
  CANCELLED: "CANCELLED",
  CANCELED: "CANCELLED",
  CANCEL: "CANCELLED",
  PARTIAL_CANCELLED: "PARTIAL_CANCELLED",
  PARTIAL_CANCELED: "PARTIAL_CANCELLED",
  PARTIAL_CANCEL: "PARTIAL_CANCELLED",
};

/** 대조 실패를 진단하려고 남기는 응답 모양. 주문자 이름·연락처·상품명 같은 값은 빼고 필드 이름과 상태·금액만 남긴다 */
function inquiryShape(body: FirstPayResponse | null, matched?: Record<string, boolean>) {
  const data = body?.data ?? {};
  const pick = (key: string) => (key in data ? `${typeof data[key]}:${text(data[key]).slice(0, 20)}` : "-");
  return JSON.stringify({
    code: text(body?.code),
    keys: Object.keys(data).sort(),
    replyCode: text(data.replyCode),
    transaction: text(data.transaction).slice(0, 30),
    amount: pick("amount"),
    totalAmount: pick("totalAmount"),
    cancelAmount: pick("cancelAmount"),
    remainAmount: pick("remainAmount"),
    ...(matched && { matched }),
  });
}

/** 거래 결과(data.replyCode)로 끝나는 요청(취소·빌키 삭제)의 결과: 0000이어야 성공 */
function replyResult(body: FirstPayResponse | null) {
  const replyCode = text(body?.data?.replyCode);
  return {
    ok: transportOk(body) && replyCode === "0000",
    rejected: (transportOk(body) && Boolean(replyCode) && replyCode !== "0000") || (!transportOk(body) && /^P\d{3}$/.test(text(body?.code))),
    orderId: text(body?.data?.mxIssueNo),
    mxId: text(body?.data?.mxId),
    issueDate: text(body?.data?.mxIssueDate),
    amount: text(body?.data?.amount),
    code: replyCode || text(body?.code) || "NO_RESPONSE",
    message: text(body?.data?.replyMessage) || text(body?.message),
  };
}

// ── 정기결제(빌키) ────────────────────────────────────────────────────────
// https://developers.firstpay.co.kr/ko/integration/checkout/subscription/billing-key-api
// 1. 서버가 카드 등록 창 URL을 받아(payments_bill_url) 브라우저를 보낸다. 회원번호(custNo)당 카드 1장이다.
// 2. 고객이 약관 동의·휴대폰 본인인증·카드 정보 입력을 마치면 창이 returnUrl로 빌키를 폼 POST한다(hashData로 검증).
//    고객이 취소하면 code 9000과 message만 온다(회원번호 없음).
// 3. 결제할 때 빌키로 승인(bill/approval)한다. 고객 인증 없이 바로 승인된다. 취소는 bill/cancel, 카드 삭제는 bill/delete.
// 해시는 개발계에서 확인했다(2026-10-28): 등록 mxId+custNo+passKey, 승인·취소 mxId+mxIssueNo+amount+passKey
// (오류 가이드 표의 mxIssueDate 포함 표기는 틀림), 삭제 mxId+billKey+passKey. 틀리면 HTTP 400·code 9010이다.

/** 카드 등록 창 URL 발급. KPN 결과 화면은 건너뛴다(resultView false): 고객이 결과 화면에서 창을 닫아도 빌키를 받게 */
export async function requestFirstPayBillingWindow(input: { custNo: string; custName?: string; returnUrl: string }): Promise<FirstPayWindow> {
  const cfg = config();
  const body = await post(
    `${cfg.baseUrl}/payments_bill_url`,
    {
      mxId: cfg.mxId,
      custNo: input.custNo,
      custName: input.custName?.slice(0, 64) || undefined,
      returnUrl: input.returnUrl,
      callHash: sha256(cfg.mxId + input.custNo + cfg.passKey),
      lang: "ko",
      resultView: false,
    },
    15_000,
  );
  const pcUrl = body?.data?.forwardUrl;
  const mobileUrl = body?.data?.forwardMUrl;
  if (!transportOk(body) || !isFirstPayUrl(pcUrl, cfg) || !isFirstPayUrl(mobileUrl, cfg)) {
    throw new FirstPayError(body?.message ? `카드 등록 창을 열지 못했어요 (${body.code}: ${body.message})` : "카드 등록 창을 열지 못했어요");
  }
  return { pcUrl, mobileUrl };
}

/** 카드 등록 결과(returnUrl 폼)가 결제사가 보낸 것인지: hashData = SHA256(custNo + billKey + passKey) */
export function verifyFirstPayBillingResult(input: { custNo: string; billKey: string; hashData: string }) {
  const expected = Buffer.from(sha256(input.custNo + input.billKey + config().passKey));
  const received = Buffer.from(input.hashData.trim().toLowerCase());
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** 정기결제 승인: 등록한 빌키로 바로 승인한다. 주문일시는 취소 때 같은 값을 보내야 해서 주문 생성 시각으로 만든다 */
export async function approveFirstPayBilling(input: {
  orderId: string;
  createdAt: Date;
  amount: number;
  billKey: string;
  orderName: string;
  custName?: string;
  email?: string;
}): Promise<FirstPayApproval> {
  const cfg = config();
  const body = await post(
    `${cfg.baseUrl}/bill/approval`,
    {
      mxId: cfg.mxId,
      mxIssueNo: input.orderId,
      mxIssueDate: firstPayIssueDate(input.createdAt),
      amount: input.amount,
      billKey: input.billKey,
      orderName: input.orderName.slice(0, 256),
      custName: input.custName?.slice(0, 64) || undefined,
      // 정기결제 승인은 이메일을 32자까지 받는다.
      email: input.email && input.email.length <= 32 ? input.email : undefined,
      callHash: sha256(cfg.mxId + input.orderId + input.amount + cfg.passKey),
    },
    30_000,
  );
  return approvalResult(body);
}

/** 정기결제 승인 취소. 승인된 거래가 없으면 P502(원거래없음)가 온다 */
export async function cancelFirstPayBilling(input: { orderId: string; createdAt: Date; amount: number; partial?: boolean }) {
  const cfg = config();
  const body = await post(
    cfg.baseUrl + (input.partial ? "/api/v1/bill_cancel" : "/bill/cancel"),
    {
      mxId: cfg.mxId,
      mxIssueNo: input.orderId,
      mxIssueDate: firstPayIssueDate(input.createdAt),
      amount: input.amount,
      callHash: sha256(cfg.mxId + input.orderId + input.amount + cfg.passKey),
    },
    30_000,
  );
  return replyResult(body);
}

/** 빌키 삭제(카드 삭제·교체·탈퇴). 이미 없는 빌키면 P759(미등록 BILL KEY)가 온다 */
export async function deleteFirstPayBillKey(billKey: string) {
  const cfg = config();
  const body = await post(`${cfg.baseUrl}/bill/delete`, { mxId: cfg.mxId, billKey, callHash: sha256(cfg.mxId + billKey + cfg.passKey) }, 15_000);
  return replyResult(body);
}

/** 이미 지워진 빌키 응답 코드 */
export const FIRSTPAY_UNKNOWN_BILL_KEY = "P759";

/** 발급사 코드(issCd) → 카드사 이름 (개발자센터 코드 모음) */
const ISSUERS: Record<string, string> = {
  "01": "비씨카드",
  "02": "신한카드",
  "03": "삼성카드",
  "04": "현대카드",
  "05": "롯데카드",
  "06": "JCB카드",
  "07": "KB국민카드",
  "08": "외환카드",
  "09": "해외카드",
  "10": "우리카드",
  "11": "수협카드",
  "12": "농협카드",
  "13": "씨티카드",
  "14": "우리카드",
  "15": "씨티카드",
  "17": "신협카드",
  "18": "은련카드",
  "19": "롯데카드",
  "22": "제주카드",
  "23": "광주카드",
  "24": "전북카드",
  "25": "조흥카드",
  "26": "주택카드",
  "27": "하나카드",
  "30": "씨티카드",
};

export const firstPayIssuerName = (issCd: string) => ISSUERS[issCd.trim()] ?? "카드";

/**
 * 화면에 보일 카드번호. 결제사가 준 가린 카드번호(viewCardNo)가 실제로 가려져 있을 때만 그대로 쓰고,
 * 아니면 카드번호 앞 4자리(cardNo)로 만든다. 가리지 않은 카드번호는 저장하지 않는다.
 */
export function firstPayMaskedCardNo(input: { viewCardNo: string; cardNo: string }) {
  const view = input.viewCardNo.trim();
  if (view.length <= 19 && view.includes("*") && view.replace(/\D/g, "").length <= 10) return view;
  const prefix = input.cardNo.replace(/\D/g, "").slice(0, 4);
  return prefix ? `${prefix}-****-****-****` : "";
}
