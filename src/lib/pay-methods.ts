/*
 * 웹 단건 결제에서 고르는 결제수단과 그 수단을 받는 결제사 경로. 서버와 브라우저가 함께 쓴다(비밀값 없음).
 * 어떤 경로를 여는지는 관리자 설정 payRoutes가, 실제로 쓸 수 있는지는 서버(lib/pay-routing.ts)가 정한다.
 */

/** 화면에 보이는 순서. 카드는 언제나 마지막에 남는 기본 수단이다 */
export const PAY_METHODS = ["kakaopay", "naverpay", "tosspay", "payco", "samsungpay", "samsungwallet", "lpay", "elevenpay", "card"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export type EasyMethod = Exclude<PayMethod, "card">;
export type PayGateway = "toss" | "firstpay";

/** 주문의 method 열과 화면·관리자 표에 쓰는 이름. 승인되면 결제사가 알려 준 실제 수단 이름으로 바뀐다 */
export const PAY_METHOD_LABEL: Record<PayMethod, string> = {
  kakaopay: "카카오페이",
  naverpay: "네이버페이",
  tosspay: "토스페이",
  payco: "페이코",
  samsungpay: "삼성페이",
  samsungwallet: "삼성월렛 머니",
  lpay: "L페이",
  elevenpay: "11페이",
  card: "신용·체크카드",
};

/** 토스페이먼츠 결제창 자체창 코드 (card.easyPay) */
export const TOSS_EASY_CODE: Partial<Record<EasyMethod, string>> = {
  kakaopay: "KAKAOPAY",
  naverpay: "NAVERPAY",
  tosspay: "TOSSPAY",
  payco: "PAYCO",
};

/** 퍼스트페이 간편결제 코드 (cardSelect, 결제수단 조회의 isuNo) */
export const FIRSTPAY_EASY_CODE: Record<EasyMethod, string> = {
  kakaopay: "X4",
  naverpay: "X7",
  tosspay: "X8",
  payco: "W2",
  samsungpay: "X9",
  samsungwallet: "Y1",
  lpay: "X5",
  elevenpay: "W1",
};

/** 관리자가 여닫을 수 있는 경로. 퍼스트페이 카드는 끌 수 없는 기본 경로라 넣지 않는다 */
export const PAY_ROUTES = [
  { gateway: "toss", method: "kakaopay" },
  { gateway: "toss", method: "naverpay" },
  { gateway: "toss", method: "tosspay" },
  { gateway: "toss", method: "payco" },
  { gateway: "toss", method: "card" },
  { gateway: "firstpay", method: "kakaopay" },
  { gateway: "firstpay", method: "naverpay" },
  { gateway: "firstpay", method: "tosspay" },
  { gateway: "firstpay", method: "payco" },
  { gateway: "firstpay", method: "samsungpay" },
  { gateway: "firstpay", method: "samsungwallet" },
  { gateway: "firstpay", method: "lpay" },
  { gateway: "firstpay", method: "elevenpay" },
] as const satisfies readonly { gateway: PayGateway; method: PayMethod }[];
export type PayRouteKey = `${PayGateway}.${PayMethod}`;
export const payRouteKey = (r: { gateway: PayGateway; method: PayMethod }): PayRouteKey => `${r.gateway}.${r.method}`;

/** off: 닫음, admin: 관리자 계정만(실결제 확인용), all: 모든 회원 */
export const PAY_STAGES = ["off", "admin", "all"] as const;
export type PayStage = (typeof PAY_STAGES)[number];
export const PAY_STAGE_LABEL: Record<PayStage, string> = { off: "끔", admin: "관리자만", all: "모든 회원" };

/** 설정 문자열("toss.kakaopay:all,…")을 읽는다. 모르는 경로·단계는 닫힌 것으로 본다 */
export function parsePayRoutes(value: string): Partial<Record<PayRouteKey, PayStage>> {
  const known = new Set<string>(PAY_ROUTES.map(payRouteKey));
  const out: Partial<Record<PayRouteKey, PayStage>> = {};
  for (const part of value.split(",")) {
    const [key, stage] = part.trim().split(":");
    if (known.has(key) && (stage === "admin" || stage === "all")) out[key as PayRouteKey] = stage;
  }
  return out;
}

export function formatPayRoutes(stages: Partial<Record<PayRouteKey, PayStage>>) {
  return PAY_ROUTES.map(payRouteKey).filter((key) => (stages[key] ?? "off") !== "off").map((key) => `${key}:${stages[key]}`).join(",");
}

export type PayMenu = {
  /** 이 회원에게 열린 경로. 같은 수단이 둘이면 앞의 결제사를 먼저 쓴다 */
  routes: { method: PayMethod; gateway: PayGateway }[];
  /** 토스로 오늘(한국 시간) 더 충전할 수 있는 금액(원) */
  tossLeft: number;
  /** 심사 계정의 테스트 결제인지 */
  test: boolean;
  /** 성인 인증이 끝나는 시각(ISO). 인증하지 않았거나 만료됐으면 null이고, 토스로 받는 결제를 할 수 없다 */
  adultUntil: string | null;
};
/** needsAdult: 결제 전에 휴대폰 본인확인으로 만 19세 이상인지 확인해야 하는 수단 */
export type PayChoice = { method: PayMethod; gateway: PayGateway; blocked: string | null; needsAdult: boolean };

/** 토스 충전은 한국 시간 하루 합계가 이 금액 미만이어야 한다 */
export const TOSS_CHARGE_LIMIT = 50_000;

function tossBlock(menu: PayMenu, kind: "charge" | "pass", price: number) {
  if (kind !== "charge" || price <= menu.tossLeft) return null;
  if (price >= TOSS_CHARGE_LIMIT) return "한 번에 5만 원 미만까지 결제할 수 있어요";
  return "하루 5만 원 미만까지라 오늘은 이 금액을 결제할 수 없어요";
}

/**
 * 상품 하나에 보여 줄 결제수단 목록. 같은 수단에 결제사가 둘이면 한도에 걸리지 않고 성인 인증 없이 바로 낼 수 있는 쪽을 고르고,
 * 모두 막혔을 때만 이유와 함께 막힌 수단으로 보여 준다. 화면과 주문 생성이 같은 계산을 쓴다.
 */
export function payChoices(menu: PayMenu, kind: "charge" | "pass", price: number): PayChoice[] {
  return PAY_METHODS.flatMap((method) => {
    const routes = menu.routes.filter((r) => r.method === method)
      .map((r) => ({
        ...r,
        blocked: r.gateway === "toss" ? tossBlock(menu, kind, price) : null,
        needsAdult: r.gateway === "toss" && !menu.adultUntil,
      }));
    const usable = routes.find((r) => !r.blocked && !r.needsAdult) ?? routes.find((r) => !r.blocked) ?? routes[0];
    return usable ? [usable] : [];
  });
}

/** 고른 적이 있으면 그 수단, 아니면 마지막에 쓴 수단, 없으면 바로 쓸 수 있는 첫 수단. 막힌 수단은 고르지 않는다 */
export function pickMethod(choices: PayChoice[], ...wanted: (PayMethod | null)[]): PayMethod {
  const usable = choices.filter((c) => !c.blocked);
  return wanted.find((m) => m && usable.some((c) => c.method === m)) ?? (usable.find((c) => !c.needsAdult) ?? usable[0])?.method ?? "card";
}

/** 주문의 method 값에서 고른 수단을 되찾는다("카카오페이 (국민카드)"처럼 뒤에 덧붙은 값도 받는다) */
export function payMethodOf(label: string | null): PayMethod | null {
  if (!label) return null;
  if (label === "삼성월렛 (머니)") return "samsungwallet";
  return PAY_METHODS.find((m) => label.startsWith(PAY_METHOD_LABEL[m])) ?? (/카드/.test(label) ? "card" : null);
}

export function easyMethodOf(label: string | null): EasyMethod | null {
  const method = payMethodOf(label);
  return method && method !== "card" ? method : null;
}
