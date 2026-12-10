import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { niceDecrypt, niceIntegrity, niceKeys, niceProvider, parseNiceResult, resetNiceTokenCache } from "@/lib/identity/nice";
import { IdentityProviderError } from "@/lib/identity/types";

/*
 * NICE 통합인증 API v1.0 어댑터 테스트. 키 유도·무결성·복호화는 공식 가이드(3. 중요 정보 보안)의 절차를
 * WebCrypto로 따로 구현한 값과 맞춰 보고, API 호출은 fetch를 바꿔 끼워 순서·헤더·본문을 확인한다.
 */

const subtle = globalThis.crypto.subtle;
const utf8 = new TextEncoder();
const isCode = (code: IdentityProviderError["code"]) => (err: unknown) => err instanceof IdentityProviderError && err.code === code;

/** 가이드 3.1 [1]: PBKDF2WithHmacSHA256(ticket, transaction_id, iterators, 512비트) → base64url(패딩 없음) */
async function guideKeyString(ticket: string, transactionId: string, iterators: number) {
  const base = await subtle.importKey("raw", utf8.encode(ticket), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: utf8.encode(transactionId), iterations: iterators }, base, 512);
  return Buffer.from(bits).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** NICE 쪽 암호화(가이드 3.3의 역): base64url(IV 16바이트 + AES-256-GCM 암호문 + 태그 16바이트), 키는 키 문자열 앞 32자 */
async function encryptLikeNice(plain: string, keyString: string) {
  const key = await subtle.importKey("raw", utf8.encode(keyString.slice(0, 32)), "AES-GCM", false, ["encrypt"]);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, utf8.encode(plain));
  return Buffer.concat([Buffer.from(iv), Buffer.from(sealed)]).toString("base64url");
}

/** 가이드 3.2: HMAC-SHA256(키 문자열 48~80번째 글자, enc_data) → base64url(패딩 없음) */
async function guideIntegrity(encData: string, keyString: string) {
  const key = await subtle.importKey("raw", utf8.encode(keyString.slice(48, 80)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await subtle.sign("HMAC", key, utf8.encode(encData))).toString("base64url");
}

const TICKET = "UzEyMDI1MTExMzA5NTQ0MjI3NDE1Njc3QTM0RDBBRUZEMjI5MzUzQzEz";
const TX_ID = "UzE0MUQyNkFDOEQ3NzYyMDIwMjUxMTEzMTAwMjM3MzM4OTQ5QUMwMkU";
const REQUEST_ID = "0123456789abcdef0123456789abcd";
const RESULT = {
  name: "홍길동",
  birthdate: "19950324",
  gender: "1",
  national_info: "0",
  di: "DI-VALUE",
  ci: "CI-IGNORED",
  mobile_co: "1",
  mobile_no: "01012345678",
};

describe("NICE 키·무결성·복호화", () => {
  it("키 문자열 앞 32자를 AES-256 키로, 48번째부터 32자를 HMAC 키로 쓴다", async () => {
    const keyString = await guideKeyString(TICKET, TX_ID, 66);
    assert.equal(keyString.length, 86);
    const keys = niceKeys(TICKET, TX_ID, 66);
    assert.deepEqual(keys.key, Buffer.from(keyString.slice(0, 32)));
    assert.equal(keys.hmacKey, keyString.slice(48, 80));
  });

  it("NICE가 암호화한 결과(한글 포함)를 복호화하고 무결성 값을 같게 만든다", async () => {
    const keyString = await guideKeyString(TICKET, TX_ID, 4);
    const encData = await encryptLikeNice(JSON.stringify(RESULT), keyString);
    const keys = niceKeys(TICKET, TX_ID, 4);
    assert.equal(niceIntegrity(encData, keys.hmacKey), await guideIntegrity(encData, keyString));
    assert.deepEqual(JSON.parse(niceDecrypt(encData, keys.key)), RESULT);
  });

  it("암호문이 바뀌면 복호화하지 않는다(GCM 인증 태그)", async () => {
    const keyString = await guideKeyString(TICKET, TX_ID, 4);
    const bytes = Buffer.from(await encryptLikeNice(JSON.stringify(RESULT), keyString), "base64url");
    bytes[20] ^= 1;
    assert.throws(() => niceDecrypt(bytes.toString("base64url"), niceKeys(TICKET, TX_ID, 4).key));
  });
});

describe("parseNiceResult", () => {
  it("생년월일·DI만 꺼낸다(이름·휴대폰 번호·CI는 쓰지 않는다)", () => {
    assert.deepEqual(parseNiceResult(RESULT), { birthDate: "1995-03-24", di: "DI-VALUE" });
  });

  it("DI나 생년월일이 없거나 틀리면 잘못된 결과로 본다", () => {
    for (const broken of [{ ...RESULT, di: "" }, { ...RESULT, birthdate: "19951340" }, { ...RESULT, birthdate: undefined }]) {
      assert.throws(() => parseNiceResult(broken), isCode("invalid"));
    }
  });
});

type Call = { api: string; authorization: string; body: Record<string, unknown> };

/** NICE API를 흉내 낸다. handler가 돌려준 값을 JSON 응답으로 보낸다 */
function stubNice(handler: (call: Call, index: number) => Record<string, unknown> | Promise<Record<string, unknown>>) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://auth.niceid.co.kr");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Content-Type"), "application/json");
    assert.match(headers.get("X-Intc-DevLang") ?? "", /^(macOS|Windows|Linux)\/Node\.js$/);
    const call = { api: url.pathname.replace("/ido/intc/v1.0/auth/", ""), authorization: headers.get("Authorization") ?? "", body: JSON.parse(String(init?.body)) };
    calls.push(call);
    return Response.json(await handler(call, calls.length - 1));
  }) as typeof fetch;
  return { calls, restore: () => void (globalThis.fetch = original) };
}

let issued = 0;
/** 새 접근 토큰(발급할 때마다 토큰·ticket·iterators가 다르다) */
function tokenResponse(expiresAt = Date.now() + 24 * 3_600_000) {
  issued++;
  return { result_code: "0000", result_message: "정상처리", access_token: `tok-${issued}`, token_type: "Bearer", expires_in: expiresAt, iterators: 10 + issued, ticket: `ticket-${issued}` };
}
const urlResponse = (n: number) => ({
  result_code: "0000",
  result_message: "정상처리",
  request_no: REQUEST_ID,
  auth_url: `https://nice.checkplus.co.kr/ido/cert/request/S${n}`,
  transaction_id: `tx-${n}`,
});

beforeEach(() => {
  process.env.NICE_CLIENT_ID = "NI-client-id";
  process.env.NICE_CLIENT_SECRET = "client-secret";
  delete process.env.NICE_API_URL;
  resetNiceTokenCache();
  issued = 0;
});

describe("niceProvider.start", () => {
  const returnUrl = `https://areun.ai/api/identity/callback/nice/${REQUEST_ID}`;

  it("토큰을 받아 인증 URL을 요청하고 표준창 주소로 보낸다(토큰은 다시 쓴다)", async () => {
    const nice = stubNice(({ api }, i) => (api === "token" ? tokenResponse() : urlResponse(i)));
    try {
      const first = await niceProvider.start({ requestId: REQUEST_ID, returnUrl });
      assert.deepEqual(first.form, { action: "https://nice.checkplus.co.kr/ido/cert/request/S1", method: "GET", fields: {} });
      assert.equal(first.providerTxId, "tx-1");
      assert.deepEqual(JSON.parse(first.secret ?? "{}"), { transactionId: "tx-1", accessToken: "tok-1", ticket: "ticket-1", iterators: 11 });
      await niceProvider.start({ requestId: REQUEST_ID, returnUrl });

      assert.deepEqual(
        nice.calls.map((c) => c.api),
        ["token", "url", "url"],
      );
      const [token, url] = nice.calls;
      // Basic base64url(client_id:client_secret), 패딩 없음
      assert.equal(token.authorization, `Basic ${Buffer.from("NI-client-id:client-secret").toString("base64url")}`);
      assert.doesNotMatch(token.authorization, /=/);
      assert.equal(token.body.grant_type, "client_credentials");
      assert.ok(String(token.body.request_no).length >= 20 && String(token.body.request_no).length <= 50);
      assert.equal(url.authorization, "Bearer tok-1");
      assert.deepEqual(url.body, {
        request_no: REQUEST_ID,
        return_url: returnUrl,
        close_url: returnUrl,
        svc_types: ["M"],
        method_type: "GET",
        exp_mods: ["closeButtonOn"],
      });
    } finally {
      nice.restore();
    }
  });

  it("토큰이 거절되면 새 토큰으로 한 번 더 하고, 만료가 30분 안이면 미리 새로 받는다", async () => {
    let rejectNextUrl = false;
    const nice = stubNice(({ api, authorization }, i) => {
      // 첫 토큰(tok-1)만 10분 뒤 만료
      if (api === "token") return issued === 0 ? tokenResponse(Date.now() + 10 * 60_000) : tokenResponse();
      if (rejectNextUrl && authorization === "Bearer tok-2") return { result_code: "1003", result_message: "접근 토큰 만료 오류" };
      return urlResponse(i);
    });
    try {
      await niceProvider.start({ requestId: REQUEST_ID, returnUrl }); // tok-1: 10분 뒤 만료
      await niceProvider.start({ requestId: REQUEST_ID, returnUrl }); // 만료가 가까워 tok-2를 받는다
      rejectNextUrl = true;
      const third = await niceProvider.start({ requestId: REQUEST_ID, returnUrl }); // tok-2 거절 → tok-3
      assert.equal(JSON.parse(third.secret ?? "{}").accessToken, "tok-3");
      assert.deepEqual(
        nice.calls.map((c) => `${c.api}:${c.authorization.replace(/^Basic .*/, "basic")}`),
        ["token:basic", "url:Bearer tok-1", "token:basic", "url:Bearer tok-2", "url:Bearer tok-2", "token:basic", "url:Bearer tok-3"],
      );
    } finally {
      nice.restore();
    }
  });

  it("허용되지 않은 IP(1007)는 설정 오류로 끝내고 다시 시도하지 않는다", async () => {
    const nice = stubNice(() => ({ result_code: "1007", result_message: "허용되지 않은 IP 접근" }));
    try {
      await assert.rejects(niceProvider.start({ requestId: REQUEST_ID, returnUrl }), (err: unknown) => {
        assert.ok(isCode("config")(err));
        assert.match((err as Error).message, /1007/);
        return true;
      });
      assert.equal(nice.calls.length, 1);
    } finally {
      nice.restore();
    }
  });

  it("NICE_API_URL로 중계 주소를 쓸 수 있다", async () => {
    process.env.NICE_API_URL = "https://nice-relay.example.com/";
    const original = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return Response.json(urls.length === 1 ? tokenResponse() : urlResponse(1));
    }) as typeof fetch;
    try {
      await niceProvider.start({ requestId: REQUEST_ID, returnUrl });
      assert.deepEqual(urls, ["https://nice-relay.example.com/ido/intc/v1.0/auth/token", "https://nice-relay.example.com/ido/intc/v1.0/auth/url"]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("중계 주소의 비밀 경로 뒤에 API 경로를 잇는다(scripts/ops/nice-relay)", async () => {
    const secretPath = "0123456789abcdef0123456789abcdef0123456789abcdef";
    process.env.NICE_API_URL = `https://nice-relay.example.com/${secretPath}/`;
    const original = globalThis.fetch;
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return Response.json(urls.length === 1 ? tokenResponse() : urlResponse(1));
    }) as typeof fetch;
    try {
      await niceProvider.start({ requestId: REQUEST_ID, returnUrl });
      assert.deepEqual(urls, [
        `https://nice-relay.example.com/${secretPath}/ido/intc/v1.0/auth/token`,
        `https://nice-relay.example.com/${secretPath}/ido/intc/v1.0/auth/url`,
      ]);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("niceProvider.complete", () => {
  const saved = { transactionId: TX_ID, accessToken: "tok-start", ticket: TICKET, iterators: 7 };
  const secret = JSON.stringify(saved);
  const params = (query: Record<string, string>) => new URLSearchParams(query);

  /** 결과 요청에 쓴 토큰의 ticket·iterators로 암호화한 정상 응답 */
  async function resultResponse(ticket: string, iterators: number, body: Record<string, unknown> = RESULT) {
    const keyString = await guideKeyString(ticket, TX_ID, iterators);
    const encData = await encryptLikeNice(JSON.stringify(body), keyString);
    return { result_code: "0000", result_message: "정상처리", enc_data: encData, integrity_value: await guideIntegrity(encData, keyString) };
  }

  it("web_transaction_id로 결과를 받아 무결성을 확인하고 생년월일·DI를 돌려준다", async () => {
    const nice = stubNice(() => resultResponse(TICKET, 7));
    try {
      const result = await niceProvider.complete({ requestId: REQUEST_ID, params: params({ web_transaction_id: "WEB-TX" }), secret });
      assert.deepEqual(result, { birthDate: "1995-03-24", di: "DI-VALUE" });
      assert.equal(nice.calls.length, 1);
      assert.equal(nice.calls[0].api, "result");
      assert.equal(nice.calls[0].authorization, "Bearer tok-start");
      assert.deepEqual(nice.calls[0].body, { web_transaction_id: "WEB-TX", transaction_id: TX_ID, request_no: REQUEST_ID });
    } finally {
      nice.restore();
    }
  });

  it("web_transaction_id 없이 돌아오면(닫기·미완료) NICE를 부르지 않고 취소로 본다", async () => {
    const nice = stubNice(() => assert.fail("호출하면 안 된다"));
    try {
      await assert.rejects(niceProvider.complete({ requestId: REQUEST_ID, params: params({}), secret }), isCode("cancelled"));
    } finally {
      nice.restore();
    }
  });

  it("무결성 값이 없거나 다르면 결과를 버린다", async () => {
    for (const integrity of ["", "AAAA"]) {
      const nice = stubNice(async () => ({ ...(await resultResponse(TICKET, 7)), integrity_value: integrity }));
      try {
        await assert.rejects(niceProvider.complete({ requestId: REQUEST_ID, params: params({ web_transaction_id: "W" }), secret }), isCode("invalid"));
      } finally {
        nice.restore();
      }
    }
  });

  it("시작 때 토큰이 거절되면 새 토큰으로 다시 받고 그 토큰의 키로 복호화한다", async () => {
    const nice = stubNice(({ api, authorization }) => {
      if (api === "token") return tokenResponse();
      if (authorization === "Bearer tok-start") return { result_code: "3043", result_message: "유효시간 만료된 토큰" };
      return resultResponse("ticket-1", 11);
    });
    try {
      const result = await niceProvider.complete({ requestId: REQUEST_ID, params: params({ web_transaction_id: "W" }), secret });
      assert.deepEqual(result, { birthDate: "1995-03-24", di: "DI-VALUE" });
      assert.deepEqual(
        nice.calls.map((c) => c.api),
        ["result", "token", "result"],
      );
    } finally {
      nice.restore();
    }
  });

  it("인증 성공 건이 아니면(3032) 오류로 끝낸다", async () => {
    const nice = stubNice(() => ({ result_code: "3032", result_message: "인증 성공건이 아니거나 유효시간 초과" }));
    try {
      await assert.rejects(niceProvider.complete({ requestId: REQUEST_ID, params: params({ web_transaction_id: "W" }), secret }), isCode("provider"));
      assert.equal(nice.calls.length, 1);
    } finally {
      nice.restore();
    }
  });

  it("요청 정보가 없으면 결과를 받지 않는다", async () => {
    const nice = stubNice(() => assert.fail("호출하면 안 된다"));
    try {
      await assert.rejects(niceProvider.complete({ requestId: REQUEST_ID, params: params({ web_transaction_id: "W" }), secret: null }), isCode("invalid"));
    } finally {
      nice.restore();
    }
  });
});
