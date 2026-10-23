import "server-only";
import { normalizeBirthDate } from "./policy";
import { IdentityProviderError, type IdentityProvider } from "./types";

/** 모의 본인확인 화면 경로(로컬 개발 전용, src/app/identity/mock) */
export const MOCK_IDENTITY_PATH = "/identity/mock";

/**
 * 로컬 개발용 모의 본인확인. 운영(NODE_ENV=production)에서는 쓸 수 없다(providers.ts).
 * 모의 화면에서 고른 생년월일·DI를 그대로 결과로 받으므로 흐름·판정·저장 확인에만 쓴다.
 */
export const mockProvider: IdentityProvider = {
  id: "mock",
  label: "모의 본인확인(로컬 개발용)",

  async start({ requestId, returnUrl }) {
    return {
      form: { action: MOCK_IDENTITY_PATH, method: "GET", fields: { request: requestId, return_url: returnUrl } },
      providerTxId: requestId,
      secret: null,
    };
  },

  callbackTxId: (params) => params.get("request"),

  async complete({ params }) {
    if (params.get("result") !== "ok") throw new IdentityProviderError("cancelled", "본인확인을 취소했어요");
    const requestId = params.get("request")?.trim() ?? "";
    const birthDate = normalizeBirthDate(params.get("birthdate"));
    const di = params.get("di")?.trim() ?? "";
    if (!requestId || !birthDate || !di) throw new IdentityProviderError("invalid", "모의 본인확인 값이 올바르지 않아요");
    return { requestId, birthDate, di };
  },
};
