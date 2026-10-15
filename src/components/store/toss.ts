/*
 * 토스페이먼츠 결제창 SDK(v2 standard) 로더. 클라이언트에서만 호출한다.
 * https://docs.tosspayments.com/guides/v2/payment-window/integration
 */

const SDK_URL = "https://js.tosspayments.com/v2/standard";

type TossPaymentRequest = {
  method: "CARD";
  amount: { currency: "KRW"; value: number };
  orderId: string;
  orderName: string;
  successUrl: string;
  failUrl: string;
  customerEmail?: string;
  customerName?: string;
  card?: { flowMode?: "DEFAULT" | "DIRECT"; useEscrow?: boolean; useCardPoint?: boolean; useAppCardOnly?: boolean };
};

type TossPaymentsInstance = {
  payment: (opts: { customerKey: string }) => { requestPayment: (req: TossPaymentRequest) => Promise<unknown> };
};

type TossPaymentsFactory = (clientKey: string) => TossPaymentsInstance;

declare global {
  interface Window {
    TossPayments?: TossPaymentsFactory;
  }
}

let loading: Promise<TossPaymentsFactory> | null = null;

export function loadTossPayments(): Promise<TossPaymentsFactory> {
  if (typeof window === "undefined") return Promise.reject(new Error("브라우저에서만 결제할 수 있어요"));
  if (window.TossPayments) return Promise.resolve(window.TossPayments);
  loading ??= new Promise<TossPaymentsFactory>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => (window.TossPayments ? resolve(window.TossPayments) : reject(new Error("결제 모듈을 불러오지 못했어요")));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("결제 모듈을 불러오지 못했어요. 네트워크를 확인해 주세요"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export type TossCheckoutInput = {
  orderId: string;
  amount: number;
  orderName: string;
  clientKey: string;
  customerKey: string;
  customerEmail: string;
  customerName: string;
};

/** 결제창을 연다. 성공·실패 시 결제창이 successUrl/failUrl로 이동시킨다. 창을 닫으면 오류(code)로 끝난다. */
export async function openTossPayment(input: TossCheckoutInput) {
  const TossPayments = await loadTossPayments();
  const payment = TossPayments(input.clientKey).payment({ customerKey: input.customerKey });
  const origin = window.location.origin;
  await payment.requestPayment({
    method: "CARD",
    amount: { currency: "KRW", value: input.amount },
    orderId: input.orderId,
    orderName: input.orderName,
    successUrl: `${origin}/store/payment/success`,
    failUrl: `${origin}/store/payment/fail`,
    customerEmail: input.customerEmail || undefined,
    customerName: input.customerName || undefined,
    card: { flowMode: "DEFAULT", useEscrow: false, useCardPoint: false, useAppCardOnly: false },
  });
}

/** SDK 오류에서 code·message를 꺼낸다 */
export function tossError(err: unknown) {
  const e = (err ?? {}) as { code?: unknown; message?: unknown };
  return {
    code: typeof e.code === "string" ? e.code : undefined,
    message: typeof e.message === "string" ? e.message : "결제를 진행하지 못했어요",
  };
}

export const TOSS_CANCEL_CODES = new Set(["USER_CANCEL", "PAY_PROCESS_CANCELED"]);
