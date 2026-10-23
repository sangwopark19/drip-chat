import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { normalizeBirthDate } from "./policy";
import { IdentityProviderError, type IdentityProvider, type ProviderResult } from "./types";

/*
 * NICE평가정보 휴대폰본인확인(통합형 API) 어댑터.
 *
 * 공식 개발가이드는 계약 후에만 배포된다. 지금 흐름은 공개된 구현 사례(NICE Java 예제를 Node로 옮긴 코드)를 따른다:
 * 액세스 토큰(OAuth2) → 암호화 토큰 → 대칭키·IV·HMAC 키 생성 → 요청 데이터 AES-128-CBC 암호화와 무결성 값 → 표준창 POST
 * → returnurl(GET)로 돌아온 enc_data를 같은 키로 복호화(EUC-KR).
 * 계약 후 테스트 키로 결과 필드(resultcode·requestno·birthdate·di), 콜백 파라미터, 표준창 옵션(authtype·popupyn)을 확인한다.
 * CI는 받지 않는다(계약 때 CI 미수신으로 신청). 받으면 정보통신망법 제23조의5 연계정보 이용기관 의무가 생긴다.
 */

const apiUrl = () => process.env.NICE_API_URL?.trim() || "https://svc.niceapi.co.kr:22001";
const standardUrl = () => process.env.NICE_STANDARD_URL?.trim() || "https://nice.checkplus.co.kr/CheckPlusSafeModel/service.cb";

type NiceConfig = { clientId: string; clientSecret: string; productId: string };
export type NiceKeys = { key: string; iv: string; hmacKey: string };

export function niceConfig(): NiceConfig | null {
  const clientId = process.env.NICE_CLIENT_ID?.trim();
  const clientSecret = process.env.NICE_CLIENT_SECRET?.trim();
  const productId = process.env.NICE_PRODUCT_ID?.trim();
  return clientId && clientSecret && productId ? { clientId, clientSecret, productId } : null;
}

/** 대칭키·IV·HMAC 키: SHA-256(req_dtim + req_no + token_val)의 base64 문자열을 잘라 쓴다 */
export function niceKeys(reqDtim: string, reqNo: string, tokenVal: string): NiceKeys {
  const hash = createHash("sha256").update(reqDtim.trim() + reqNo.trim() + tokenVal.trim()).digest("base64");
  return { key: hash.slice(0, 16), iv: hash.slice(-16), hmacKey: hash.slice(0, 32) };
}

export function niceEncrypt(plain: string | Buffer, keys: NiceKeys) {
  const cipher = createCipheriv("aes-128-cbc", Buffer.from(keys.key), Buffer.from(keys.iv));
  const data = typeof plain === "string" ? Buffer.from(plain, "utf8") : plain;
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("base64");
}

export function niceIntegrity(encData: string, hmacKey: string) {
  return createHmac("sha256", Buffer.from(hmacKey)).update(encData).digest("base64");
}

/** 결과 복호화. NICE 결과는 EUC-KR로 온다 */
export function niceDecrypt(encData: string, keys: NiceKeys) {
  const decipher = createDecipheriv("aes-128-cbc", Buffer.from(keys.key), Buffer.from(keys.iv));
  const bytes = Buffer.concat([decipher.update(Buffer.from(encData, "base64")), decipher.final()]);
  return new TextDecoder("euc-kr").decode(bytes);
}

/** 복호화한 결과 JSON에서 우리가 쓰는 값만 꺼낸다 */
export function parseNiceResult(data: unknown): ProviderResult {
  const r = (data ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof r[key] === "string" ? (r[key] as string).trim() : "");
  if (text("resultcode") !== "0000") {
    throw new IdentityProviderError("cancelled", `본인확인이 완료되지 않았어요 (${text("resultcode") || "결과 없음"})`);
  }
  const requestId = text("requestno");
  const birthDate = normalizeBirthDate(text("birthdate"));
  const di = text("di");
  if (!requestId || !birthDate || !di) throw new IdentityProviderError("invalid", "본인확인 결과에 필요한 값이 없어요");
  return { requestId, birthDate, di };
}

/** KST 기준 YYYYMMDDHHmmss */
function kstTimestamp(date = new Date()) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

/** 쿼리로 온 base64 값의 '+'가 공백으로 바뀐 경우를 되돌린다 */
const base64Param = (params: URLSearchParams, key: string) => (params.get(key) ?? "").replace(/ /g, "+");

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

type NiceBody = { dataHeader?: { GW_RSLT_CD?: string; GW_RSLT_MSG?: string }; dataBody?: Record<string, unknown> };

async function niceFetch(path: string, init: RequestInit) {
  const res = await fetch(`${apiUrl()}${path}`, { ...init, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  const body = (await res.json().catch(() => null)) as NiceBody | null;
  if (!res.ok || body?.dataHeader?.GW_RSLT_CD !== "1200" || !body.dataBody) {
    const code = body?.dataHeader?.GW_RSLT_CD ?? "";
    throw new IdentityProviderError("provider", `NICE API 오류 (HTTP ${res.status} ${code} ${body?.dataHeader?.GW_RSLT_MSG ?? ""})`.trim());
  }
  return body.dataBody;
}

/** 만료까지 이만큼 남으면 미리 새 토큰을 받는다 */
const TOKEN_REFRESH_MARGIN_MS = 60_000;

/** 액세스 토큰은 오래 유효하므로 인스턴스 안에서 다시 쓴다(만료가 다가오면 새로 받는다) */
let cachedToken: { value: string; expiresAt: number } | null = null;

async function issueAccessToken(config: NiceConfig) {
  const body = await niceFetch("/digital/niceid/oauth/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: "default" }),
  });
  const token = typeof body.access_token === "string" ? body.access_token : "";
  if (!token) throw new IdentityProviderError("provider", "NICE 액세스 토큰을 받지 못했어요");
  const expiresIn = Number(body.expires_in);
  cachedToken = { value: token, expiresAt: expiresIn > 0 ? Date.now() + expiresIn * 1000 : Number.POSITIVE_INFINITY };
  return token;
}

async function cryptoTokenWith(config: NiceConfig, token: string, reqDtim: string, reqNo: string) {
  const authorization = Buffer.from(`${token}:${Math.floor(Date.now() / 1000)}:${config.clientId}`).toString("base64");
  const body = await niceFetch("/digital/niceid/api/v1.0/common/crypto/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `bearer ${authorization}`,
      client_id: config.clientId,
      productID: config.productId,
    },
    body: JSON.stringify({ dataHeader: { CNTY_CD: "ko" }, dataBody: { req_dtim: reqDtim, req_no: reqNo, enc_mode: "1" } }),
  });
  if (body.rsp_cd !== "P000") throw new IdentityProviderError("provider", `NICE 암호화 토큰 오류 (${String(body.rsp_cd ?? "")})`);
  const siteCode = String(body.site_code ?? "");
  const tokenVersionId = String(body.token_version_id ?? "");
  const tokenVal = String(body.token_val ?? "");
  if (!siteCode || !tokenVersionId || !tokenVal) throw new IdentityProviderError("provider", "NICE 암호화 토큰 응답에 값이 없어요");
  return { siteCode, tokenVersionId, tokenVal };
}

async function requestCryptoToken(config: NiceConfig, reqDtim: string, reqNo: string) {
  const cached = cachedToken && cachedToken.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS ? cachedToken.value : null;
  if (!cached) return cryptoTokenWith(config, await issueAccessToken(config), reqDtim, reqNo);
  try {
    return await cryptoTokenWith(config, cached, reqDtim, reqNo);
  } catch {
    // 캐시한 토큰이 만료·폐기됐을 수 있으니 새 토큰으로 한 번만 다시 시도한다(이용자 시도를 실패로 끝내지 않게).
    cachedToken = null;
    return cryptoTokenWith(config, await issueAccessToken(config), reqDtim, reqNo);
  }
}

function parseKeys(secret: string | null): NiceKeys {
  try {
    const keys = JSON.parse(secret ?? "") as Partial<NiceKeys>;
    if (keys.key && keys.iv && keys.hmacKey) return { key: keys.key, iv: keys.iv, hmacKey: keys.hmacKey };
  } catch {
    // 아래에서 처리
  }
  throw new IdentityProviderError("invalid", "본인확인 요청 키가 없어요");
}

export const niceProvider: IdentityProvider = {
  id: "nice",
  label: "NICE평가정보",

  async start({ requestId, returnUrl }) {
    const config = niceConfig();
    if (!config) throw new IdentityProviderError("config", "NICE 본인확인 설정(NICE_CLIENT_ID·NICE_CLIENT_SECRET·NICE_PRODUCT_ID)이 없어요");
    const reqDtim = kstTimestamp();
    const { siteCode, tokenVersionId, tokenVal } = await requestCryptoToken(config, reqDtim, requestId);
    const keys = niceKeys(reqDtim, requestId, tokenVal);
    const payload = JSON.stringify({
      requestno: requestId,
      returnurl: returnUrl,
      sitecode: siteCode,
      // M: 휴대폰 본인확인. 결과는 GET으로 받는다(교차 사이트 POST에는 SameSite=Lax 세션 쿠키가 실리지 않는다).
      authtype: "M",
      methodtype: "get",
      popupyn: "N",
      receivedata: "",
    });
    const encData = niceEncrypt(payload, keys);
    return {
      form: {
        action: standardUrl(),
        method: "POST",
        fields: { m: "service", token_version_id: tokenVersionId, enc_data: encData, integrity_value: niceIntegrity(encData, keys.hmacKey) },
      },
      providerTxId: tokenVersionId,
      secret: JSON.stringify(keys),
    };
  },

  callbackTxId: (params) => params.get("token_version_id"),

  async complete({ params, secret }) {
    const keys = parseKeys(secret);
    const encData = base64Param(params, "enc_data");
    const integrity = base64Param(params, "integrity_value");
    if (!encData) throw new IdentityProviderError("cancelled", "본인확인 결과가 없어요");
    // 위변조된 결과(예: 생년월일 바이트 조작)를 막기 위해 무결성 값을 반드시 확인한다.
    if (!integrity || !safeEqual(niceIntegrity(encData, keys.hmacKey), integrity)) {
      throw new IdentityProviderError("invalid", "본인확인 결과의 무결성 값이 맞지 않아요");
    }
    let data: unknown;
    try {
      data = JSON.parse(niceDecrypt(encData, keys));
    } catch {
      throw new IdentityProviderError("invalid", "본인확인 결과를 복호화하지 못했어요");
    }
    return parseNiceResult(data);
  },
};
