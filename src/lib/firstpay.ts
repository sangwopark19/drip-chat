import "server-only";
import { createHash } from "node:crypto";

/*
 * 한국결제네트웍스(KPN) 퍼스트페이 결제창 연동 (API 방식 단건 결제, 신용카드).
 * https://developers.firstpay.co.kr/ko/integration/checkout/one-time/api
 * 1. 서버가 결제창 URL을 받아(payments_url) 브라우저를 그 주소로 보낸다.
 * 2. 카드사 인증이 끝나면 결제창이 returnUrl로 결과를 폼 POST한다(code 0000이면 fdTid·approvalUrl 포함).
 * 3. 서버가 approvalUrl로 승인을 요청하고, data.replyCode가 0000이어야 결제가 끝난다(인증 후 24시간 안).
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
const transportOk = (body: FirstPayResponse | null) => body?.code === "200" || body?.code === "0000";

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

export type FirstPayApproval =
  | { ok: true; tid: string; mxIssueNo: string; amount: number; method: string }
  | { ok: false; code: string; message: string };

/** 승인 요청. approvalUrl은 returnUrl로 받은 값이고 결제창 서버 주소여야 한다 */
export async function approveFirstPay(input: { approvalUrl: string; mxIssueNo: string; fdTid: string }): Promise<FirstPayApproval> {
  const cfg = config();
  const approvalUrl: string = input.approvalUrl;
  if (!isFirstPayUrl(approvalUrl, cfg)) {
    console.error("[firstpay] 결제창 서버가 아닌 승인 주소를 거부했어요", input.approvalUrl.slice(0, 120));
    return { ok: false, code: "INVALID_APPROVAL_URL", message: "승인 주소가 올바르지 않아요" };
  }
  const body = await post(
    input.approvalUrl,
    { mxId: cfg.mxId, mxIssueNo: input.mxIssueNo, fdTid: input.fdTid, callHash: sha256(cfg.mxId + input.mxIssueNo + cfg.passKey) },
    30_000,
  );
  const data = body?.data ?? null;
  if (!transportOk(body) || !data) return { ok: false, code: text(body?.code) || "NO_RESPONSE", message: text(body?.message) || "승인 응답을 받지 못했어요" };
  if (data.replyCode !== "0000") {
    return { ok: false, code: text(data.replyCode) || "APPROVAL_FAILED", message: text(data.replyMessage) || "카드 승인이 거절됐어요" };
  }
  const issuer = text(data.issName).trim();
  return {
    ok: true,
    tid: text(data.tid),
    mxIssueNo: text(data.mxIssueNo),
    amount: Number(data.amount),
    method: issuer ? `신용카드 (${issuer})` : "신용카드",
  };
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
  reason: string;
}): Promise<{ ok: boolean; code: string; message: string }> {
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
      netCancelFlag: input.net ? "Y" : undefined,
    },
    30_000,
  );
  const replyCode = text(body?.data?.replyCode);
  return {
    ok: transportOk(body) && replyCode === "0000",
    code: replyCode || text(body?.code) || "NO_RESPONSE",
    message: text(body?.data?.replyMessage) || text(body?.message),
  };
}
