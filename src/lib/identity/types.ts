/** 브라우저가 업체 본인확인 창으로 가는 방법. GET이면 action에 fields를 쿼리로 붙여 이동하고, POST면 폼을 보낸다 */
export type ProviderForm = { action: string; method: "GET" | "POST"; fields: Record<string, string> };

export type ProviderStart = {
  form: ProviderForm;
  /** 업체 거래 식별값(NICE transaction_id 등). 기록·문의용 */
  providerTxId: string;
  /** 결과를 받을 때 쓰는 요청별 비밀값(없으면 null). 요청 행에 잠깐 두고 끝나면 지운다 */
  secret: string | null;
};

/** 업체 결과에서 우리가 쓰는 값. 이름·휴대폰 번호·CI 등 나머지는 받더라도 버린다 */
export type ProviderResult = {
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
  /** 본인확인 창을 연다. returnUrl은 이 요청 전용 결과 주소(/api/identity/callback/<업체>/<요청 번호>)다 */
  start(input: { requestId: string; returnUrl: string }): Promise<ProviderStart>;
  /** 결과 주소로 돌아온 쿼리로 결과를 검증·조회한다. 실패하면 IdentityProviderError를 던진다(창을 닫았으면 cancelled) */
  complete(input: { requestId: string; params: URLSearchParams; secret: string | null }): Promise<ProviderResult>;
}
