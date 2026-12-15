import { PAID_POINT_VALID_YEARS, POINT_NAME } from "@/lib/config";

/** 운영자 개별·일괄 지급 화면과 서버 액션에서만 쓴다. 기존 거래나 결제사의 주문은 사유로 재분류하지 않는다. */
export const GRANT_NOTE = {
  bonus: `보너스 ${POINT_NAME}은 대화에 쓸 수 있고 AI 이미지·후원에는 쓸 수 없어요. 테스트에는 개발용을 선택하세요.`,
  dev: `테스트·제작자 지원에는 개발용 ${POINT_NAME}을 지급하세요. 대화·AI 이미지에 쓸 수 있고 후원·제작자 수익 정산에서 제외돼요.`,
  paid: `유료 ${POINT_NAME}은 후원과 제작자 현금 정산에 쓰여요. 유효기간은 ${PAID_POINT_VALID_YEARS}년이에요. 실결제 지급·정정에만 쓰고 테스트에는 개발용을 선택하세요.`,
};

export const TEST_GRANT_ERROR = `테스트에는 유료 ${POINT_NAME}을 지급할 수 없어요. 개발용을 선택하세요.`;

export function isTestGrantReason(reason: string) {
  // 구분자를 끼운 표기도 확인하되 contest, latest, 콘테스트 같은 일반 단어는 구분한다.
  const words = reason.normalize("NFKC").toLowerCase().replace(/[\s\p{Cc}\p{Cf}\p{P}\p{S}]+/gu, " ");
  const compact = words.replaceAll("콘테스트", "").replaceAll(" ", "");
  return /테스트|테스터|개발용|시험용|모의결제|가상결제|샌드박스/.test(compact)
    || /(?:^|[^a-z])(?:t *e *s *t(?:ing|ers?|account|payment|credit|grant)?|qa|dev|mock|sandbox)(?![a-z])/.test(words);
}
