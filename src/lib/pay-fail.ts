/*
 * 결제하지 못했을 때 회원에게 보여 줄 안내. 결제사가 알려 준 코드와 주문에 남긴 이유(failReason)로 정한다.
 */

type Notice = { title: string; description: string };

const CANCELED: Notice = { title: "결제를 취소했어요", description: "결제창을 닫아 결제가 진행되지 않았어요. 금액은 청구되지 않아요." };

const UNAVAILABLE: Notice = { title: "지금은 이 결제수단을 쓸 수 없어요", description: "금액은 청구되지 않았어요. 다른 결제수단으로 다시 결제해 주세요." };

/** 자주 나오는 결제창 오류 코드는 우리 문구로 안내한다. 나머지는 결제사 메시지를 보여 준다. */
const KNOWN_CODES: Record<string, Notice> = {
  PAY_PROCESS_CANCELED: CANCELED,
  USER_CANCEL: CANCELED,
  // 퍼스트페이: 고객 취소 / 카드사 인증 취소 / 결제창 30분 초과
  "9000": CANCELED,
  "9121": { title: "카드 인증을 취소했어요", description: "카드사 인증을 마치지 않아 결제가 진행되지 않았어요. 금액은 청구되지 않아요." },
  "9013": { title: "결제 시간이 지났어요", description: "결제창을 연 뒤 30분이 지나 결제가 취소됐어요. 다시 결제해 주세요." },
  // 퍼스트페이: 점검 중이거나 계약되지 않은 간편결제
  "9016": UNAVAILABLE,
  "9017": UNAVAILABLE,
  "9103": UNAVAILABLE,
  "9200": UNAVAILABLE,
  "9214": UNAVAILABLE,
  // 토스페이먼츠: 결제창이 이유를 알려 주지 않고 열리지 않은 경우
  UNKNOWN: { title: "결제창을 열지 못했어요", description: "금액은 청구되지 않았어요. 잠시 후 다시 시도하거나 다른 결제수단으로 결제해 주세요." },
  PAY_PROCESS_ABORTED: { title: "결제가 중단됐어요", description: "같은 문제가 계속되면 다른 카드나 결제수단으로 결제해 주세요." },
  REJECT_CARD_COMPANY: {
    title: "카드사에서 결제를 거절했어요",
    description: "카드 정보, 한도, 해외 결제 차단 설정 등을 확인하거나 다른 카드나 결제수단으로 결제해 주세요.",
  },
};

/** 토스는 이 코드의 원인(쓸 수 없는 카드 등)을 메시지로만 알려 준다. 우리 안내 앞에 그대로 보여 준다. */
const REASON_IN_MESSAGE = new Set(["PAY_PROCESS_ABORTED", "REJECT_CARD_COMPANY"]);

export const isKnownFailCode = (code: string) => Object.hasOwn(KNOWN_CODES, code);

/** 주문에 남긴 "코드: 안내"에서 안내만 꺼낸다. 코드는 화면에 따로 보여 준다 */
export function failReasonText(reason: string | null | undefined) {
  return reason?.replace(/^[A-Z0-9_]+: /, "").trim() ?? "";
}

export function payFailNotice(code: string, reason: string | null | undefined): Notice & { canceled: boolean } {
  const known = isKnownFailCode(code) ? KNOWN_CODES[code] : undefined;
  if (!known) {
    return { title: "결제하지 못했어요", description: failReasonText(reason) || "결제를 완료하지 못했어요. 결제 내역을 확인해 주세요.", canceled: false };
  }
  const told = REASON_IN_MESSAGE.has(code) && reason?.startsWith(code + ": ") ? failReasonText(reason) : "";
  return {
    title: known.title,
    description: told ? `${/[.!?]$/.test(told) ? told : told + "."} ${known.description}` : known.description,
    canceled: known === CANCELED || code === "9121",
  };
}
