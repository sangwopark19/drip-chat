import "server-only";
import { firstPayConfig } from "@/lib/firstpay";
import { adultVerificationExpiresAt, isAdultVerificationValid } from "@/lib/identity/policy";
import { parsePayRoutes, PAY_ROUTES, payChoices, payRouteKey, type PayGateway, type PayMenu, type PayMethod, type PayStage } from "@/lib/pay-methods";
import { ADULT_CHECK_REQUIRED, paymentProviderFor, PaymentError, realPaymentsOpen, tossChargeLeft, type OrderKind, type PaySelection } from "@/lib/payments";
import { getSetting } from "@/lib/settings";
import { tossLiveConfig, tossReviewConfig, type Buyer } from "@/lib/toss-review";

/*
 * 회원에게 보여 줄 웹 단건 결제수단. 두 가지가 모두 맞아야 열린다.
 * 1. 키: 토스는 라이브 키 한 벌(심사 계정은 테스트 키), 퍼스트페이 간편결제는 운영계 가맹점.
 * 2. 관리자 설정 payRoutes: 수단·결제사마다 끔 / 관리자만 / 모든 회원. 재배포 없이 바로 닫을 수 있다.
 * 토스로 받는 결제는 이 둘과 별개로 성인 인증(휴대폰 본인확인)을 마친 회원만 할 수 있다. 심사 계정도 같다.
 * 설정이 비어 있으면(기본) 지금까지와 똑같이 퍼스트페이 카드만 남는다. 자동 충전은 여기를 거치지 않고 퍼스트페이 빌키만 쓴다.
 */

const EMPTY: PayMenu = { routes: [], tossLeft: 0, test: false, adultUntil: null };

export async function payMenu(buyer: Buyer | null): Promise<PayMenu> {
  const base = paymentProviderFor(buyer);
  if (!buyer || (base !== "firstpay" && base !== "toss")) return EMPTY;
  const review = base === "toss";
  const stages = parsePayRoutes(await getSetting("payRoutes"));
  // 심사 계정은 테스트 키라 청구되지 않는다. 공개 전에 새 수단을 먼저 눌러 보는 계정으로 쓴다.
  const early = review || buyer.role === "admin";
  const toss = review ? tossReviewConfig() : realPaymentsOpen() && tossLiveConfig();
  const easyFirstPay = !review && firstPayConfig()?.live;
  const routes: PayMenu["routes"] = PAY_ROUTES.filter((route) => {
    const stage = stages[payRouteKey(route)];
    return (stage === "all" || (stage === "admin" && early)) && (route.gateway === "toss" ? toss : easyFirstPay);
  }).map(({ gateway, method }) => ({ gateway, method }));
  // 심사 계정의 기본 카드 경로는 토스 통합 결제창, 일반 회원은 퍼스트페이 카드 결제창이다.
  if (!routes.some((r) => r.method === "card" && r.gateway === base)) routes.push({ method: "card", gateway: base });
  const usesToss = routes.some((r) => r.gateway === "toss");
  const adultAt = buyer.adultVerifiedAt;
  return {
    routes,
    tossLeft: usesToss ? await tossChargeLeft(buyer.id, review ? "toss_test" : "toss") : 0,
    test: review,
    adultUntil: adultAt && isAdultVerificationValid(adultAt) ? adultVerificationExpiresAt(adultAt).toISOString() : null,
  };
}

/** 토스로 결제할 수 있는 회원인지. 이 회원은 성인 콘텐츠를 숨기는 중에도 결제에 필요한 성인 인증을 할 수 있어야 한다. */
export async function hasTossRoute(buyer: Buyer) {
  return (await payMenu(buyer)).routes.some((r) => r.gateway === "toss");
}

/**
 * 토스 수단을 이 단계로 열 키가 있는지. 테스트 키만 있으면 '관리자만'까지 연다. 그때는 심사 계정에만 보여서,
 * 라이브 키를 넣기 전에 우리 상점의 간편결제를 청구 없이 눌러 볼 수 있다(카카오페이는 우리 테스트 키로만 시험된다).
 */
export function tossStageReady(stage: PayStage) {
  return Boolean(tossLiveConfig() || (stage === "admin" && tossReviewConfig()));
}

/** 고른 수단을 어느 결제사로 받을지 서버에서 다시 정한다. 화면을 연 뒤 닫혔거나 한도를 넘었으면 이유를 알려 준다. */
export async function selectPayment(buyer: Buyer, method: PayMethod, kind: OrderKind, price: number, expectedGateway?: PayGateway): Promise<PaySelection> {
  const choice = payChoices(await payMenu(buyer), kind, price).find((c) => c.method === method);
  if (!choice) throw new PaymentError("지금은 이 결제수단을 이용할 수 없어요. 다른 결제수단을 골라 주세요.");
  if (choice.blocked) throw new PaymentError(`${choice.blocked}. 다른 결제수단을 골라 주세요.`);
  if (expectedGateway && expectedGateway !== choice.gateway) {
    throw new PaymentError("결제사가 바뀌었어요. 결제 확인 창을 다시 열고 확인해 주세요.");
  }
  if (choice.needsAdult) throw new PaymentError(ADULT_CHECK_REQUIRED);
  return { gateway: choice.gateway, method: choice.method };
}
