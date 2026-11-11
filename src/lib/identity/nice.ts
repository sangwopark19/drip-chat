import "server-only";
import { createDecipheriv, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { normalizeBirthDate } from "./policy";
import { IdentityProviderError, type IdentityProvider, type ProviderResult } from "./types";

/*
 * NICE평가정보 본인확인 표준창(휴대폰, 상품 CL703) 어댑터 — NICE 통합인증 API v1.0.
 * 기준: 계약 후 받은 개발 안내 메일과 공식 가이드 https://auth-guide.niceid.co.kr/ (2026-11-11 확인).
 *
 * 1. 접근 토큰: POST /token, Basic base64url(client_id:client_secret). 24시간 유효하고 ticket·iterators를 함께 준다.
 * 2. 인증 URL: POST /url, Bearer 토큰. request_no(20~50바이트)·return_url·svc_types ["M"]로 auth_url·transaction_id(10분 유효)를 받는다.
 * 3. 브라우저를 auth_url(표준창)로 보낸다. 인증을 마치면 return_url?web_transaction_id=…(GET)로 돌아오고,
 *    닫기를 누르면 close_url로 그 값 없이 돌아온다.
 * 4. 인증 결과: POST /result, Bearer 토큰. web_transaction_id·transaction_id·request_no로 enc_data·integrity_value를 받는다(한 번만).
 * 5. 키: PBKDF2-HMAC-SHA256(ticket, transaction_id, iterators, 512비트)의 base64url(패딩 없음) 문자열에서
 *    앞 32자 = AES-256 키, 48번째부터 32자 = HMAC 키. NICE는 결과 요청에 쓴 토큰의 ticket·iterators로 암호화한다.
 *    integrity_value = base64url(HMAC-SHA256(enc_data)), enc_data = base64url(IV 16바이트 + AES-256-GCM 암호문 + 태그 16바이트).
 *
 * 세 API 모두 NICE 포털에 등록한 서버 IP에서만 받는다(아니면 1007). 나가는 IP가 고정되지 않는 곳에서는
 * NICE_API_URL을 고정 IP 중계(가이드의 Proxy 안내: /ido 경로를 auth.niceid.co.kr로 넘김) 주소로 바꾼다.
 * 결과에는 계약한 항목(이름·성별·휴대폰 번호·CI 등)이 함께 오지만 생년월일·DI만 꺼내고 나머지는 저장·기록하지 않는다.
 */

const DEFAULT_API_URL = "https://auth.niceid.co.kr";
const API_PATH = "/ido/intc/v1.0/auth";
/** 표준창에 보일 인증 수단: 휴대폰(계약 상품 CL703) */
const SVC_TYPES = ["M"];

/** 응답 코드(가이드 '5. 통합인증 응답코드') */
const RESULT_OK = "0000";
const IP_DENIED = "1007";
/** 토큰이 만료·폐기돼 새 토큰으로 한 번 더 하면 되는 코드 */
const TOKEN_ERROR_CODES = new Set(["1003", "1004", "1012", "1013", "3041", "3042", "3043", "3044", "3045", "3046"]);

/** 남은 유효 시간이 이보다 짧은 토큰은 새로 받는다(요청 10분 동안 결과 조회까지 같은 토큰을 쓰도록) */
const TOKEN_REFRESH_MARGIN_MS = 30 * 60 * 1000;

type NiceConfig = { clientId: string; clientSecret: string; apiUrl: string };
type NiceKeyMaterial = { accessToken: string; ticket: string; iterators: number };
type NiceToken = NiceKeyMaterial & { expiresAt: number };
/** 요청 행(identity_verifications.secret)에 잠깐 두는 값. 결과 조회·복호화에 쓰고 끝나면 지운다 */
type NiceRequestSecret = NiceKeyMaterial & { transactionId: string };

export function niceConfig(): NiceConfig | null {
  const clientId = process.env.NICE_CLIENT_ID?.trim();
  const clientSecret = process.env.NICE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const apiUrl = (process.env.NICE_API_URL?.trim() || DEFAULT_API_URL).replace(/\/+$/, "");
  return { clientId, clientSecret, apiUrl };
}

/** AES-256 키(32바이트)와 HMAC 키(32자). 유도한 문자열을 base64 디코딩하지 않고 글자 그대로 쓴다 */
export function niceKeys(ticket: string, transactionId: string, iterators: number) {
  const keyString = pbkdf2Sync(ticket, transactionId, iterators, 64, "sha256").toString("base64url");
  return { key: Buffer.from(keyString.slice(0, 32), "utf8"), hmacKey: keyString.slice(48, 80) };
}

/** 무결성 값: enc_data 문자열의 HMAC-SHA256을 base64url(패딩 없음)로 */
export function niceIntegrity(encData: string, hmacKey: string) {
  return createHmac("sha256", hmacKey).update(encData).digest("base64url");
}

/** enc_data 복호화: 앞 16바이트 IV, 끝 16바이트 인증 태그, 가운데 AES-256-GCM 암호문. 결과는 UTF-8 JSON 문자열이다 */
export function niceDecrypt(encData: string, key: Buffer) {
  const bytes = Buffer.from(encData, "base64url");
  if (bytes.length <= 32) throw new Error("enc_data가 너무 짧아요");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 16));
  decipher.setAuthTag(bytes.subarray(bytes.length - 16));
  return Buffer.concat([decipher.update(bytes.subarray(16, bytes.length - 16)), decipher.final()]).toString("utf8");
}

/** 복호화한 결과 JSON에서 생년월일·DI만 꺼낸다(이름·휴대폰 번호·CI 등은 쓰지 않는다) */
export function parseNiceResult(data: unknown): ProviderResult {
  const r = (data ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof r[key] === "string" ? (r[key] as string).trim() : "");
  const birthDate = normalizeBirthDate(text("birthdate"));
  const di = text("di");
  if (!birthDate || !di) throw new IdentityProviderError("invalid", "본인확인 결과에 생년월일이나 DI가 없어요");
  return { birthDate, di };
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** NICE API가 0000이 아닌 코드를 돌려줬다. 허용 IP가 아니면(1007) 설정 문제로 본다 */
class NiceApiError extends IdentityProviderError {
  constructor(
    readonly resultCode: string,
    message: string,
  ) {
    super(resultCode === IP_DENIED ? "config" : "provider", message);
  }
}

const isTokenError = (err: unknown) => err instanceof NiceApiError && TOKEN_ERROR_CODES.has(err.resultCode);
const OS_NAMES: Record<string, string> = { darwin: "macOS", win32: "Windows" };
/** 가이드가 요구하는 개발 환경 헤더(운영체계/개발언어) */
const devLang = () => `${OS_NAMES[process.platform] ?? "Linux"}/Node.js`;
/** 요청 고유번호(20~50바이트). 토큰 요청용이라 NICE가 값을 따지지 않는다 */
const tokenRequestNo = () => `areun${Date.now()}${randomBytes(8).toString("hex")}`;
const text = (data: Record<string, unknown>, key: string) => (typeof data[key] === "string" ? (data[key] as string) : "");

async function niceCall(config: NiceConfig, api: "token" | "url" | "result", authorization: string, body: Record<string, unknown>) {
  let res: Response;
  try {
    res = await fetch(`${config.apiUrl}${API_PATH}/${api}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authorization, "X-Intc-DevLang": devLang() },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new IdentityProviderError("provider", `NICE ${api} 요청 실패: ${err instanceof Error ? err.message : String(err)}`);
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const code = data ? text(data, "result_code") : "";
  if (!data || code !== RESULT_OK) {
    const detail = `NICE ${api} 오류 (HTTP ${res.status} ${code || "응답 없음"} ${data ? text(data, "result_message") : ""})`.trim();
    throw new NiceApiError(code, code === IP_DENIED ? `${detail} — NICE 포털에 이 서버의 나가는 IP를 등록해야 해요` : detail);
  }
  return data;
}

/*
 * 토큰은 24시간 유효하고, 새로 받아도 이전 토큰은 계속 쓸 수 있다(2026-11-11 실측).
 * 그래서 인스턴스마다 하나를 받아 다시 쓴다. 동시에 들어온 요청은 같은 발급을 기다린다.
 */
let cachedToken: (NiceToken & { owner: string }) | null = null;
let pendingToken: Promise<NiceToken> | null = null;

/** 테스트용: 캐시한 토큰을 버린다 */
export function resetNiceTokenCache() {
  cachedToken = null;
  pendingToken = null;
}

async function issueToken(config: NiceConfig): Promise<NiceToken> {
  const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64url");
  const data = await niceCall(config, "token", `Basic ${basic}`, { grant_type: "client_credentials", request_no: tokenRequestNo() });
  const accessToken = text(data, "access_token");
  const ticket = text(data, "ticket");
  const iterators = Number(data.iterators);
  if (!accessToken || !ticket || !Number.isInteger(iterators) || iterators < 1) {
    throw new IdentityProviderError("provider", "NICE 접근 토큰 응답에 값이 없어요");
  }
  // expires_in은 만료 시각(epoch 밀리초)이다. 남은 초가 오면 그렇게 읽고, 없으면 24시간보다 짧게 잡는다.
  const expires = Number(data.expires_in);
  const expiresAt = expires > 1e12 ? expires : expires > 0 ? Date.now() + expires * 1000 : Date.now() + 23 * 3_600_000;
  return { accessToken, ticket, iterators, expiresAt };
}

async function accessToken(config: NiceConfig, fresh = false): Promise<NiceToken> {
  const owner = `${config.apiUrl} ${config.clientId}`;
  if (!fresh && cachedToken?.owner === owner && cachedToken.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) return cachedToken;
  if (fresh || !pendingToken) {
    const issuing: Promise<NiceToken> = issueToken(config).finally(() => {
      if (pendingToken === issuing) pendingToken = null;
    });
    pendingToken = issuing;
  }
  const token = await pendingToken;
  cachedToken = { ...token, owner };
  return token;
}

function parseSecret(secret: string | null): NiceRequestSecret {
  try {
    const s = JSON.parse(secret ?? "") as Partial<NiceRequestSecret>;
    if (s.transactionId && s.accessToken && s.ticket && Number.isInteger(s.iterators) && (s.iterators ?? 0) > 0) {
      return { transactionId: s.transactionId, accessToken: s.accessToken, ticket: s.ticket, iterators: s.iterators as number };
    }
  } catch {
    // 아래에서 처리
  }
  throw new IdentityProviderError("invalid", "본인확인 요청 정보가 없어요");
}

function requireConfig() {
  const config = niceConfig();
  if (!config) throw new IdentityProviderError("config", "NICE 본인확인 설정(NICE_CLIENT_ID·NICE_CLIENT_SECRET)이 없어요");
  return config;
}

export const niceProvider: IdentityProvider = {
  id: "nice",
  label: "NICE평가정보",

  async start({ requestId, returnUrl }) {
    const config = requireConfig();
    // 닫기 버튼도 같은 결과 주소로 보낸다(web_transaction_id가 없으면 취소로 처리). 결과는 GET으로 받는다:
    // 교차 사이트 POST에는 SameSite=Lax 로그인 쿠키가 실리지 않는다.
    const body = {
      request_no: requestId,
      return_url: returnUrl,
      close_url: returnUrl,
      svc_types: SVC_TYPES,
      method_type: "GET",
      exp_mods: ["closeButtonOn"],
    };
    let token = await accessToken(config);
    let data: Record<string, unknown>;
    try {
      data = await niceCall(config, "url", `Bearer ${token.accessToken}`, body);
    } catch (err) {
      if (!isTokenError(err)) throw err;
      // 캐시한 토큰이 만료·폐기됐으면 새 토큰으로 한 번만 다시 시도한다.
      token = await accessToken(config, true);
      data = await niceCall(config, "url", `Bearer ${token.accessToken}`, body);
    }
    const authUrl = text(data, "auth_url");
    const transactionId = text(data, "transaction_id");
    if (!transactionId || !authUrl.startsWith("https://")) throw new IdentityProviderError("provider", "NICE 인증 URL 응답에 값이 없어요");
    const secret: NiceRequestSecret = { transactionId, accessToken: token.accessToken, ticket: token.ticket, iterators: token.iterators };
    return { form: { action: authUrl, method: "GET", fields: {} }, providerTxId: transactionId, secret: JSON.stringify(secret) };
  },

  async complete({ requestId, params, secret }) {
    const webTransactionId = params.get("web_transaction_id")?.trim();
    // 인증을 마치지 않았거나 닫기를 누르면 이 값 없이 돌아온다.
    if (!webTransactionId) throw new IdentityProviderError("cancelled", "본인확인을 마치지 않았어요");
    const config = requireConfig();
    const saved = parseSecret(secret);
    const body = { web_transaction_id: webTransactionId, transaction_id: saved.transactionId, request_no: requestId };
    let keyMaterial: NiceKeyMaterial = saved;
    let data: Record<string, unknown>;
    try {
      data = await niceCall(config, "result", `Bearer ${keyMaterial.accessToken}`, body);
    } catch (err) {
      if (!isTokenError(err)) throw err;
      // 시작 때 토큰이 만료·폐기됐으면 새 토큰으로 한 번 더 받는다. NICE는 결과 요청에 쓴 토큰으로 암호화하므로 키도 새 토큰으로 만든다.
      keyMaterial = await accessToken(config, true);
      data = await niceCall(config, "result", `Bearer ${keyMaterial.accessToken}`, body);
    }
    const encData = text(data, "enc_data");
    const integrity = text(data, "integrity_value");
    if (!encData) throw new IdentityProviderError("invalid", "본인확인 결과가 비어 있어요");
    const keys = niceKeys(keyMaterial.ticket, saved.transactionId, keyMaterial.iterators);
    // 위변조된 결과(예: 생년월일 조작)를 막기 위해 무결성 값을 반드시 확인한다.
    if (!integrity || !safeEqual(niceIntegrity(encData, keys.hmacKey), integrity)) {
      throw new IdentityProviderError("invalid", "본인확인 결과의 무결성 값이 맞지 않아요");
    }
    let result: unknown;
    try {
      result = JSON.parse(niceDecrypt(encData, keys.key));
    } catch {
      throw new IdentityProviderError("invalid", "본인확인 결과를 복호화하지 못했어요");
    }
    return parseNiceResult(result);
  },
};
