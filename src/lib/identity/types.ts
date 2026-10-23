/** 브라우저가 업체 본인확인 창을 여는 폼 */
export type ProviderForm = { action: string; method: "GET" | "POST"; fields: Record<string, string> };

export type ProviderStart = {
  form: ProviderForm;
  /** 결과를 받을 때 요청을 찾는 업체 거래 식별값 */
  providerTxId: string;
  /** 결과를 복호화할 요청별 키(없으면 null). 요청 행에 잠깐 두고 끝나면 지운다 */
  secret: string | null;
};

/** 업체 결과에서 우리가 쓰는 값. 이름·휴대폰 번호·CI는 받지 않거나 버린다 */
export type ProviderResult = {
  /** 업체가 돌려준 우리 요청 번호 */
  requestId: string;
  /** YYYY-MM-DD */
  birthDate: string;
  /** 중복가입확인정보(사이트별 고유값) */
  di: string;
};

export class IdentityProviderError extends Error {
  constructor(
    readonly code: "cancelled" | "invalid" | "provider" | "config",
    message: string,
  ) {
    super(message);
    this.name = "IdentityProviderError";
  }
}

export interface IdentityProvider {
  id: string;
  /** 화면·처리방침에 보이는 업체 이름 */
  label: string;
  start(input: { requestId: string; returnUrl: string }): Promise<ProviderStart>;
  /** 결과 콜백 쿼리에서 업체 거래 식별값을 꺼낸다 */
  callbackTxId(params: URLSearchParams): string | null;
  /** 결과 콜백을 검증·복호화한다. 실패하면 IdentityProviderError를 던진다 */
  complete(input: { params: URLSearchParams; secret: string | null }): Promise<ProviderResult>;
}
