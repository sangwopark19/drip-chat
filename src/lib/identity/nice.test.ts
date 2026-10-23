import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { niceDecrypt, niceEncrypt, niceIntegrity, niceKeys, niceProvider, parseNiceResult } from "@/lib/identity/nice";
import { IdentityProviderError } from "@/lib/identity/types";

const keys = niceKeys("20261023120000", "0123456789abcdef0123456789abcd", "token-value");

describe("niceKeys", () => {
  it("SHA-256 base64 문자열의 앞 16자·뒤 16자·앞 32자를 키·IV·HMAC 키로 쓴다", () => {
    const hash = createHash("sha256").update("20261023120000" + "0123456789abcdef0123456789abcd" + "token-value").digest("base64");
    assert.deepEqual(keys, { key: hash.slice(0, 16), iv: hash.slice(-16), hmacKey: hash.slice(0, 32) });
  });
});

describe("NICE 암호화", () => {
  it("요청 데이터를 AES-128-CBC로 암호화하고 같은 키로 되돌린다", () => {
    const plain = JSON.stringify({ requestno: "abc", returnurl: "https://example.com/cb", methodtype: "get" });
    assert.equal(niceDecrypt(niceEncrypt(plain, keys), keys), plain);
  });

  it("결과의 한글(EUC-KR)을 읽는다", () => {
    // "홍길동"의 EUC-KR 바이트
    const bytes = Buffer.concat([Buffer.from('{"name":"'), Buffer.from([0xc8, 0xab, 0xb1, 0xe6, 0xb5, 0xbf]), Buffer.from('"}')]);
    assert.deepEqual(JSON.parse(niceDecrypt(niceEncrypt(bytes, keys), keys)), { name: "홍길동" });
  });

  it("무결성 값은 enc_data의 HMAC-SHA256(base64)이다", () => {
    const encData = niceEncrypt("{}", keys);
    assert.equal(niceIntegrity(encData, keys.hmacKey), createHmac("sha256", keys.hmacKey).update(encData).digest("base64"));
  });
});

describe("parseNiceResult", () => {
  const ok = { resultcode: "0000", requestno: "req-1", birthdate: "19950324", di: "DI-VALUE", ci: "CI-IGNORED", name: "홍길동" };

  it("요청 번호·생년월일·DI만 꺼낸다(CI·이름은 쓰지 않는다)", () => {
    assert.deepEqual(parseNiceResult(ok), { requestId: "req-1", birthDate: "1995-03-24", di: "DI-VALUE" });
  });

  it("성공 코드가 아니면 취소로 본다", () => {
    assert.throws(
      () => parseNiceResult({ ...ok, resultcode: "0001" }),
      (err: unknown) => err instanceof IdentityProviderError && err.code === "cancelled",
    );
  });

  it("DI나 생년월일이 없으면 잘못된 결과로 본다", () => {
    for (const broken of [{ ...ok, di: "" }, { ...ok, birthdate: "19951340" }]) {
      assert.throws(
        () => parseNiceResult(broken),
        (err: unknown) => err instanceof IdentityProviderError && err.code === "invalid",
      );
    }
  });
});

describe("niceProvider.complete", () => {
  const secret = JSON.stringify(keys);
  const result = JSON.stringify({ resultcode: "0000", requestno: "req-1", birthdate: "19950324", di: "DI-VALUE" });
  const encData = niceEncrypt(result, keys);

  it("콜백 쿼리의 '+'가 공백으로 바뀌어도 결과를 읽는다", async () => {
    const params = new URLSearchParams();
    params.set("token_version_id", "tv-1");
    params.set("enc_data", encData.replace(/\+/g, " "));
    params.set("integrity_value", niceIntegrity(encData, keys.hmacKey).replace(/\+/g, " "));
    assert.equal(niceProvider.callbackTxId(params), "tv-1");
    assert.deepEqual(await niceProvider.complete({ params, secret }), { requestId: "req-1", birthDate: "1995-03-24", di: "DI-VALUE" });
  });

  it("무결성 값이 없거나 다르면 결과를 버린다", async () => {
    for (const integrity of ["", niceIntegrity(niceEncrypt("{}", keys), keys.hmacKey)]) {
      const params = new URLSearchParams({ token_version_id: "tv-1", enc_data: encData, integrity_value: integrity });
      await assert.rejects(
        niceProvider.complete({ params, secret }),
        (err: unknown) => err instanceof IdentityProviderError && err.code === "invalid",
      );
    }
  });
});

describe("niceProvider.start", () => {
  it("액세스 토큰을 다시 쓰고, 만료가 다가오거나 거절되면 새로 받아 한 번 더 시도한다", async () => {
    process.env.NICE_CLIENT_ID = "client";
    process.env.NICE_CLIENT_SECRET = "secret";
    process.env.NICE_PRODUCT_ID = "product";
    const tokens = [
      { value: "tok-1", expiresIn: 3600 },
      { value: "tok-2", expiresIn: 30 },
      { value: "tok-3", expiresIn: 3600 },
    ];
    const calls: string[] = [];
    let issued = 0;
    let rejectNext = false;
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/oauth/oauth/token")) {
        const token = tokens[issued++];
        calls.push(`token:${token.value}`);
        return Response.json({ dataHeader: { GW_RSLT_CD: "1200" }, dataBody: { access_token: token.value, expires_in: token.expiresIn } });
      }
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      calls.push(`crypto:${Buffer.from(auth.replace(/^bearer /, ""), "base64").toString().split(":")[0]}`);
      if (rejectNext) {
        rejectNext = false;
        return Response.json({ dataHeader: { GW_RSLT_CD: "1800", GW_RSLT_MSG: "invalid token" } }, { status: 401 });
      }
      return Response.json({
        dataHeader: { GW_RSLT_CD: "1200" },
        dataBody: { rsp_cd: "P000", site_code: "SITE", token_version_id: `tv-${calls.length}`, token_val: "token-value" },
      });
    }) as typeof fetch;
    try {
      const start = () => niceProvider.start({ requestId: "0123456789abcdef0123456789abcd", returnUrl: "https://example.com/api/identity/callback/nice" });
      const first = await start(); // tok-1 발급
      assert.equal(first.form.method, "POST");
      assert.deepEqual(Object.keys(first.form.fields), ["m", "token_version_id", "enc_data", "integrity_value"]);
      assert.equal(first.providerTxId, first.form.fields.token_version_id);
      assert.deepEqual(Object.keys(JSON.parse(first.secret ?? "{}")), ["key", "iv", "hmacKey"]);
      await start(); // tok-1 다시 씀
      rejectNext = true;
      await start(); // tok-1이 거절되면 tok-2를 받아 다시 시도
      await start(); // tok-2는 30초 뒤 만료라 미리 tok-3을 받음
      assert.deepEqual(calls, [
        "token:tok-1",
        "crypto:tok-1",
        "crypto:tok-1",
        "crypto:tok-1",
        "token:tok-2",
        "crypto:tok-2",
        "token:tok-3",
        "crypto:tok-3",
      ]);
    } finally {
      globalThis.fetch = original;
    }
  });
});
