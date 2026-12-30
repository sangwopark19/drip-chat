import { POINT_NAME } from "@/lib/config";
import { effectiveDateLabel, FLAT_PRICE_TERMS_DATE, OVERHAUL_EFFECTIVE_DATE, type Policy } from "../types";
import { terms as overhaul } from "./terms-2026-12-07";

/*
 * 2026-12-30 시행본. 2026-12-22 메시지 1회 고정가로 바꾸면서 없어진 답변 뒤 차감 문장 하나만 2026-12-07 시행본에서 지운다.
 * 유료 크라운 기산일은 2026-12-07 그대로다. 원래 부칙의 '이 약관 시행일'을 그대로 두면 기산일이 옮겨지므로 날짜를 적는다.
 */
const REMOVED = "답변이 모델별 기본 분량보다 길면 넘은 분량만큼 답변이 끝난 뒤 더 차감될 수 있어요. ";
const paidBaseDate = effectiveDateLabel(OVERHAUL_EFFECTIVE_DATE);
const without = (text: string) => text.replace(REMOVED, "");

export const terms: Policy = {
  ...overhaul,
  effectiveDate: FLAT_PRICE_TERMS_DATE,
  addenda: [
    `${paidBaseDate} 전에 충전한 유료 ${POINT_NAME}은 ${paidBaseDate}에 충전한 것으로 보고 유효기간과 환불을 신청할 수 있는 기간을 계산해요.`,
  ],
  sections: overhaul.sections.map((section) => ({
    ...section,
    blocks: section.blocks.map((b) => (typeof b === "string" ? without(b) : Array.isArray(b) ? b.map(without) : b)),
  })),
};
