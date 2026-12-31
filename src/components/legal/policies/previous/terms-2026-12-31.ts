import { ADULT_VIEW_EFFECTIVE_DATE, type Policy } from "../types";
import { terms as flatPrice } from "./terms-2026-12-30";

/*
 * 2026-12-31 시행본. 성인 인증을 마치면 '성인작 보기'가 함께 켜지게 바뀐 데 맞춰,
 * 2026-12-30 시행본의 '성인 콘텐츠와 청소년 보호' 첫 문단에서 회원이 직접 켠다는 표현만 고친다. 부칙과 나머지 조항은 그대로다.
 */
export const ADULT_VIEW_BEFORE = "성인 콘텐츠는 휴대폰 본인확인으로 성인 인증을 마치고 직접 '성인작 보기'를 켠 회원만 이용할 수 있어요.";
export const ADULT_VIEW_AFTER =
  "성인 콘텐츠는 휴대폰 본인확인으로 성인 인증을 마치고 '성인작 보기'가 켜져 있는 회원만 이용할 수 있어요. 성인작 보기는 인증을 마치면 켜지고, 세이프티 필터에서 언제든 끌 수 있어요.";
const amend = (text: string) => text.replace(ADULT_VIEW_BEFORE, ADULT_VIEW_AFTER);

export const terms: Policy = {
  ...flatPrice,
  effectiveDate: ADULT_VIEW_EFFECTIVE_DATE,
  sections: flatPrice.sections.map((section) => ({
    ...section,
    blocks: section.blocks.map((b) => (typeof b === "string" ? amend(b) : Array.isArray(b) ? b.map(amend) : b)),
  })),
};
