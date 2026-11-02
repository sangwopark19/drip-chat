/*
 * 사업자 정보. NEXT_PUBLIC_* 값은 빌드 때 번들에 들어가므로 서버·클라이언트 어디서나 읽을 수 있다.
 * 값이 없으면 "준비 중"으로 표시한다. (process.env.NEXT_PUBLIC_X 를 그대로 써야 번들 치환이 된다)
 */

export const COMPANY_PENDING = "준비 중";

const RAW = {
  name: process.env.NEXT_PUBLIC_COMPANY_NAME,
  ceo: process.env.NEXT_PUBLIC_COMPANY_CEO,
  regNo: process.env.NEXT_PUBLIC_COMPANY_REG_NO,
  address: process.env.NEXT_PUBLIC_COMPANY_ADDRESS,
  phone: process.env.NEXT_PUBLIC_COMPANY_PHONE,
  email: process.env.NEXT_PUBLIC_COMPANY_EMAIL,
  ecommerceNo: process.env.NEXT_PUBLIC_COMPANY_ECOMMERCE_NO,
  // 전자상거래법 시행령 제11조의4: 호스팅서비스 제공자 상호. 서버를 옮기면 함께 바꾼다
  hosting: "Vercel Inc.",
} as const;

export type CompanyField = keyof typeof RAW;

export const COMPANY_LABELS: Record<CompanyField, string> = {
  name: "상호",
  ceo: "대표자",
  regNo: "사업자등록번호",
  ecommerceNo: "통신판매업 신고번호",
  address: "주소",
  phone: "대표전화",
  email: "이메일",
  hosting: "호스팅서비스 제공자",
};

/** 값이 설정됐는지 */
export function hasCompanyValue(field: CompanyField) {
  return Boolean(RAW[field]?.trim());
}

/** 설정값 또는 "준비 중" */
export function companyValue(field: CompanyField) {
  return RAW[field]?.trim() || COMPANY_PENDING;
}

/** 문의 이메일 (없으면 null) */
export function companyEmail() {
  return RAW.email?.trim() || null;
}

/** 신고 전이라 값이 없으면 "준비 중" 대신 칸을 숨기는 항목 */
const HIDDEN_WHEN_EMPTY: CompanyField[] = ["ecommerceNo"];

/**
 * 푸터·정책 페이지에 보여 줄 사업자 정보 순서. 카드사 심사는 사업자등록증과 같은 상호·대표자·사업자등록번호·주소와
 * 유선 대표전화를 사이트 하단에 모두 요구한다(미기재 시 반송).
 */
export function companyRows(): { field: CompanyField; label: string; value: string }[] {
  const order: CompanyField[] = ["name", "ceo", "regNo", "ecommerceNo", "address", "phone", "email", "hosting"];
  return order
    .filter((field) => hasCompanyValue(field) || !HIDDEN_WHEN_EMPTY.includes(field))
    .map((field) => ({ field, label: COMPANY_LABELS[field], value: companyValue(field) }));
}

/**
 * 공정거래위원회 사업자정보 공개페이지 (전자상거래법 시행규칙 제7조 제2항: 초기 화면에 연결).
 * 사업자등록번호가 10자리가 아니면 null
 */
export function companyInfoUrl() {
  const digits = RAW.regNo?.replace(/\D/g, "") ?? "";
  return digits.length === 10 ? `https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${digits}` : null;
}
