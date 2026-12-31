import {
  FAN_REWARD_MONTHS,
  FAN_REWARD_RATE,
  PAID_POINT_CLAIM_YEARS,
  PAID_POINT_VALID_YEARS,
  POINT_NAME,
  STAR_NAME,
} from "@/lib/config";
import { PAID_EXPIRY_NOTICE_DAYS } from "@/lib/paid-expiry";
import { AD_MEASUREMENT_EFFECTIVE_DATE, ADULT_VIEW_EFFECTIVE_DATE, OVERHAUL_EFFECTIVE_DATE, type Policy, type PolicySection } from "./types";

// 신규 앱 기능과 그 구매에만 적용한다. 기존 약관의 부칙과 별도로 게시한다.
export const MOBILE_POLICY_DATE = "2026-12-22";

const fanReward = `추천한 제작자가 팬 유입 보상 대상이면, 초대받은 회원의 첫 실결제부터 ${FAN_REWARD_MONTHS}개월간 웹과 앱의 대상 결제액 중 ${Math.round(FAN_REWARD_RATE * 100)}%를 ${STAR_NAME}으로 적립해요. 일반 친구 초대 ${POINT_NAME} 보상과 구분해요. ${STAR_NAME} 교환과 현금 정산 신청은 웹에서만 할 수 있어요.`;
const tips = `후원은 웹에서만 할 수 있고, 웹에서 충전한 유료 ${POINT_NAME}만 쓸 수 있어요. 앱 구매분과 보너스는 후원에 쓸 수 없어요.`;
const annual = `충전일부터 ${PAID_POINT_VALID_YEARS}년, 연장하면 최장 ${PAID_POINT_CLAIM_YEARS}년`;

const purchases: PolicySection = {
  title: `앱 구매 조건과 구매처별 ${POINT_NAME} 유효기간`,
  blocks: [
    "본인확인을 마친 만 19세 이상 회원이 앱에서 구매할 수 있어요. 같은 아른 계정이라면 웹과 앱의 대화와 콘텐츠에 잔액을 함께 쓸 수 있어요. 사용 기한은 구매할 때 정해지고, 다른 기기에서 쓰거나 구매를 복구해도 바뀌지 않아요.",
    {
      head: ["구매처", `유료 ${POINT_NAME}의 사용 기간`, "웹 후원"],
      rows: [
        ["웹", annual, "가능"],
        ["Google Play 신규 구매", annual, "불가"],
        ["Apple App Store", "기한 없음", "불가"],
        ["기존 무기한 Google Play 구매", "기한 없음", "불가"],
      ],
    },
    `유효기간이 있는 유료분은 만료 ${PAID_EXPIRY_NOTICE_DAYS}일 전부터 앱 ‘마이 → 지갑과 구매 내역 → 유효기간’이나 웹 상점에서 ${PAID_POINT_VALID_YEARS}년씩 직접 연장할 수 있어요. 만료 전에는 고객센터로도 요청할 수 있어요. 날짜는 한국 시간 기준이에요. 아래 본문의 유효기간과 기간 경과에 따른 만료·소멸 규정은 무기한 구매분에는 적용하지 않아요.`,
    `충전 상품에 포함된 기본 보너스는 기한이 없어요. 출석·이벤트·초대 보상은 지급할 때 안내한 기간을 따라요. 여러 구매처의 유료분을 함께 쓸 때는 만료가 가까운 순서로 쓰고, 만료일이 같으면 먼저 충전한 순서로 써요. 무기한 유료분은 그다음에 써요.`,
    tips,
    "메모리+는 30일 이용권이에요. 자동 갱신되지 않아요. Google Play에서는 이용 기간이 끝난 뒤 다시 구매할 수 있어요.",
    "앱 결제와 환불 처리는 구매한 스토어를 통해 진행해요. 지급이 확인되지 않으면 구매한 계정에서 ‘마이 → 지갑과 구매 내역 → 구매 복구’를 눌러 주세요. 청약철회나 환불, 미지급 문의는 아른 고객센터에서도 받아요. 법령과 약관에 따른 청약철회·환불 권리는 그대로 보장돼요.",
    fanReward,
  ],
};

const personalData: PolicySection = {
  title: "모바일 앱에서 처리하는 개인정보",
  blocks: [
    "앱에서 선택한 기능에 따라 아래 정보를 사용해요. 기존 웹 회원이 앱을 설치하지 않거나 선택 기능을 쓰지 않으면 해당 앱 기능을 위한 정보를 새로 수집하지 않아요.",
    [
      "로그인과 계정 보호를 위해 앱 설치 식별값, 기기 운영체제와 앱 버전, 로그인 세션 정보를 처리해요. 본인확인 결과로 연령과 이용 자격을 확인해요.",
      "구매 확인·중복 지급 방지·복구·환불을 위해 구매처, 주문과 거래 식별값, 상품, 금액, 구매 시각, 영수증 검증 정보와 처리 결과를 사용해요. 구매·복구 시 해당 스토어(Apple App Store 또는 Google Play)와 앱·상품·거래 식별값 및 구매 확인 정보를 암호화된 통신으로 주고받아요. 아른은 결제 카드번호와 카드 비밀번호를 받지 않아요.",
      "작품을 추천하고 차단한 콘텐츠를 숨기기 위해 앱의 이용 내역, 팔로우·차단 관계와 설정을 사용해요. 휴대전화 주소록을 읽지 않아요. 신고할 때는 신고 대상과 선택한 대화 맥락, 신고 사유를 처리해요.",
      "알림을 켜면 기기 알림 토큰과 수신 설정을 사용해요. iOS는 Apple의 APNs, Android는 Google의 Firebase Cloud Messaging(FCM)을 통해 기기 알림 토큰, 알림 문구와 이동용 식별값을 전송해요. 대화 원문은 알림에 넣지 않아요. 광고성 알림은 동의한 경우에만 발송하고 야간 수신은 따로 선택해요. 광고 수신 설정과 발송 내역은 대상 확인과 발송 횟수 관리에 사용해요.",
    ],
    "대화·기억, 이미지, 음성 기능을 쓰면 AI가 요청을 처리해요. 대화에는 작품과 장면 설정·호칭·페르소나·해당 방의 대화와 기억·노트, 이미지에는 그림 지시와 선택한 대화·참조 이미지·표지, 음성 합성에는 선택한 대사와 목소리 설정이 쓰여요. 답변 생성과 안전 검사 등에 필요한 정보는 Venice.ai와 해당 모델 운영사(Google, OpenAI, Anthropic 등)에 전송해요. iOS 앱에서는 처음 보내기 전에 동의를 받아요. ‘마이 → 설정’에서 처리 목적과 업체를 확인하고 기능마다 끌 수 있어요. 끄면 해당 기능을 위한 새 요청은 보내지 않아요.",
    "처리 목적이 끝난 정보는 지체 없이 파기해요. 별도 보관이 필요한 거래·분쟁 기록은 아래 ‘보유 및 이용 기간’ 기준을 적용해요. 스토어에서 직접 수집하는 결제 정보는 각 스토어의 개인정보 처리방침에 따라 처리돼요. 아래 웹 광고 측정용 픽셀과 태그는 앱의 전용 화면에서 사용하지 않아요.",
  ],
};

const creator: PolicySection = { title: "앱 구매와 제작자 보상", blocks: [tips, fanReward] };

export function mobileSection(policy: Policy, previous: boolean) {
  // 새해 운세 개정 시행 전까지 /previous가 현행 개인정보처리방침이다. 앱 안내는 두 시행본에 똑같이 붙는다.
  if (policy.slug === "privacy" && (!previous || policy.effectiveDate === AD_MEASUREMENT_EFFECTIVE_DATE)) return personalData;
  // 2월 외부 홍보 개정 전까지 /previous가 현행 약관과 제작자 정책이다.
  // 그보다 오래된 보존본이나 개정 전 개인정보처리방침에 새 내용을 덧씌우지 않는다.
  if (previous && policy.effectiveDate !== (policy.slug === "terms" ? ADULT_VIEW_EFFECTIVE_DATE : OVERHAUL_EFFECTIVE_DATE)) return undefined;
  if (policy.slug === "terms") return purchases;
  if (policy.slug === "creator") return creator;
  return undefined;
}

export function mobileReminder(slug: string, section: string) {
  if (slug === "terms" && section === `유료 서비스와 ${POINT_NAME}`) {
    return "웹 충전과 달리 Apple App Store 구매분과 기존 무기한 Google Play 구매분은 만료되지 않아요. 구매처별 유효기간과 차감 순서는 앱 구매 조건을 확인해 주세요.";
  }
  if (slug === "terms" && section === "청약철회와 환불") {
    return "앱 구매분은 해당 스토어에서 환불을 신청할 수 있어요. 아른 고객센터에도 문의할 수 있어요.";
  }
  if (slug === "creator" && section === "후원과 팬 유입 보상") return tips;
}
