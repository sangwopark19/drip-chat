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

export const BANNER_TYPES = ["hero", "strip", "popup"] as const;
export type BannerType = (typeof BANNER_TYPES)[number];
export const BANNER_TYPE_LABEL: Record<BannerType, string> = {
  hero: "상단 캐러셀",
  strip: "띠 배너",
  popup: "진입 팝업",
};

export const HOME_SECTION_KINDS = ["trending", "popular", "new", "official", "exclusive", "female", "male", "category", "tag"] as const;
export type HomeSectionKind = (typeof HOME_SECTION_KINDS)[number];
export const HOME_SECTION_KIND_LABEL: Record<HomeSectionKind, string> = {
  trending: "지금 뜨는",
  popular: "인기",
  new: "신작",
  official: "공식",
  exclusive: "드립 온리",
  female: "여성향",
  male: "남성향",
  category: "카테고리",
  tag: "태그",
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
export const CHARACTER_STATUS_LABEL: Record<string, string> = { draft: "임시 저장", published: "공개됨", deleted: "삭제됨" };

/** 이용 정지 기간(일). 36500은 영구 정지로 표시한다 */
export const SUSPEND_DAYS = [1, 3, 7, 30, 90, 365, 36_500] as const;
export const suspendDaysLabel = (days: number) => (days >= 36_500 ? "영구" : `${days}일`);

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

export const ORDER_STATUS_LABEL: Record<string, string> = { pending: "결제 대기", paid: "결제 완료", failed: "실패", canceled: "취소" };
export const ORDER_PROVIDER_LABEL: Record<string, string> = { toss: "토스페이먼츠", mock: "모의 결제" };
export const ORDER_KIND_LABEL: Record<string, string> = { charge: "충전", pass: "패스" };

export const PAYOUT_STATUS_LABEL: Record<string, string> = { requested: "신청", paid: "지급 완료", rejected: "반려" };
export const REPORT_STATUS_LABEL: Record<string, string> = { open: "미처리", resolved: "조치 완료", dismissed: "기각" };
