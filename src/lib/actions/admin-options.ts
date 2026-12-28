import { MESSAGE_FEEDBACK_REASONS } from "@/lib/chat/options";

/*
 * 관리자 화면·액션이 함께 쓰는 선택지와 표시 이름 (서버·클라이언트 공용, DB 접근 없음).
 */

export const NOTICE_CATEGORIES = ["notice", "event", "update", "policy"] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];
export const NOTICE_CATEGORY_LABEL: Record<NoticeCategory, string> = {
  notice: "공지",
  event: "이벤트",
  update: "업데이트",
  policy: "정책",
};

export const BANNER_TYPES = ["hero", "strip"] as const;
export type BannerType = (typeof BANNER_TYPES)[number];
export const BANNER_TYPE_LABEL: Record<BannerType | "popup", string> = {
  hero: "상단 캐러셀",
  strip: "띠 배너",
  popup: "이전 진입 팝업",
};

export const HOME_SECTION_KINDS = [
  "trending",
  "rising",
  "male_today",
  "popular",
  "new",
  "official",
  "exclusive",
  "boost",
  "bl",
  "hl",
  "gl",
  "category",
  "tag",
] as const;
export type HomeSectionKind = (typeof HOME_SECTION_KINDS)[number];
export const HOME_SECTION_KIND_LABEL: Record<HomeSectionKind, string> = {
  trending: "지금 뜨는",
  rising: "급상승 신작",
  male_today: "오늘의 남주 TOP 10",
  popular: "인기",
  new: "신작",
  official: "공식",
  exclusive: "아른 온리",
  boost: "신작 부스트",
  bl: "BL 인기",
  hl: "HL 인기",
  gl: "GL 인기",
  category: "카테고리",
  tag: "태그",
};
/** 편집 창에서 기준 아래에 보이는 목록 규칙 (lib/queries/home.ts) */
export const HOME_SECTION_KIND_HINT: Record<HomeSectionKind, string> = {
  trending: "공개 30일 안의 신작을 누적 대화순으로 보여 줘요.",
  rising: "공개 96시간 안의 신작 중 최근 하루 대화량 상위 30개를 섞어 10개를 보여 줘요. 대화가 있는 신작이 3개보다 적으면 섹션이 숨겨져요.",
  male_today: "한국 시간 오늘 0시부터의 대화량순으로 남자 캐릭터 10개에 순위를 붙여요. 오늘 대화가 같으면 누적 대화순이에요. GL을 고른 사용자에게는 보이지 않아요.",
  popular: "모든 캐릭터를 누적 대화순으로 보여 줘요.",
  new: "가장 최근에 공개된 순서로 보여 줘요.",
  official: "공식 캐릭터를 누적 대화순으로 보여 줘요.",
  exclusive: "아른 온리 작품을 누적 대화순으로 보여 줘요.",
  boost: "공개 7일 안의 신작, 공모전 신작(14일), 캐릭터 관리에서 신작 부스트(14일)를 켠 작품을 최근 공개순으로 보여 줘요. 섹션을 추가하지 않아도 홈 필터에 나와요.",
  bl: "BL·BL·HL 모두 작품을 좋아요순으로 보여 줘요. 전체나 BL을 고른 사용자에게만 보여요.",
  hl: "HL·BL·HL 모두 작품을 좋아요순으로 보여 줘요. 전체나 HL을 고른 사용자에게만 보여요.",
  gl: "GL 작품을 좋아요순으로 보여 줘요. 전체나 GL을 고른 사용자에게만 보여요.",
  category: "고른 카테고리를 누적 대화순으로 보여 줘요.",
  tag: "고른 태그가 붙은 캐릭터를 누적 대화순으로 보여 줘요.",
};

export const MODEL_BADGES = ["", "new", "hot", "best", "sale"] as const;
export type ModelBadge = (typeof MODEL_BADGES)[number];
export const MODEL_BADGE_LABEL: Record<ModelBadge, string> = {
  "": "없음",
  new: "NEW",
  hot: "HOT",
  best: "BEST",
  sale: "SALE",
};

export const MODERATION_LABEL: Record<string, string> = { ok: "정상", hidden: "숨김", violated: "정책 위반" };
export const VISIBILITY_LABEL: Record<string, string> = { public: "전체 공개", private: "비공개", link: "링크 공개" };
export const REVIEW_LABEL: Record<string, string> = { pending: "심사 대기", approved: "승인", rejected: "반려" };
export const CHARACTER_STATUS_LABEL: Record<string, string> = { draft: "임시 저장", published: "공개됨", withdrawn: "제작자 탈퇴 대기", deleted: "삭제됨" };

/** 영구 정지로 취급하는 기간(일) */
export const PERMANENT_SUSPEND_DAYS = 36_500;
/** 이용 정지 기간(일). 마지막 값은 영구 정지로 표시한다 */
export const SUSPEND_DAYS = [1, 3, 7, 30, 90, 365, PERMANENT_SUSPEND_DAYS] as const;
export const suspendDaysLabel = (days: number) => (days >= PERMANENT_SUSPEND_DAYS ? "영구" : `${days}일`);

/** 이용 정지 사유 유형 */
export const SUSPEND_REASONS = [
  "부정 이용·계정 악용",
  "콘텐츠·캐릭터 운영 정책 위반",
  "결제·재화 악용",
  "서비스 안정성·보안 위협",
  "괴롭힘·비방",
] as const;

/** 답변 평가 '아쉬워요' 사유 (채팅 화면과 같은 코드) */
const FEEDBACK_REASON_LABEL: Record<string, string> = {
  ...Object.fromEntries(MESSAGE_FEEDBACK_REASONS.map((r) => [r.value, r.label])),
  "": "사유 없음",
};
export const feedbackReasonLabel = (code: string) => FEEDBACK_REASON_LABEL[code] ?? code;

export const ORDER_STATUS_LABEL: Record<string, string> = { pending: "결제 대기", paid: "결제 완료", partial: "부분 환불", refund_requested: "환불 신청", refund_pending: "환불 확인 중", failed: "실패", canceled: "취소" };
export const ORDER_PROVIDER_LABEL: Record<string, string> = {
  apple: "App Store",
  play: "Google Play",
  firstpay: "KPN 퍼스트페이",
  firstpay_test: "KPN 퍼스트페이(테스트)",
  toss: "토스페이먼츠",
  toss_test: "토스페이먼츠(심사 테스트)",
  mock: "모의 결제",
};
export const ORDER_KIND_LABEL: Record<string, string> = { charge: "충전", pass: "패스" };

export const PAYOUT_STATUS_LABEL: Record<string, string> = { requested: "신청", paid: "지급 완료", rejected: "반려" };
export const REPORT_STATUS_LABEL: Record<string, string> = { open: "미처리", resolved: "조치 완료", dismissed: "기각" };
