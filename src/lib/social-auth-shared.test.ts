import assert from "node:assert/strict";
import { test } from "node:test";
import { exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { authErrorMessage } from "@/components/auth/auth-error";
import { safeNext } from "@/components/auth/safe-next";
import { generateAppleClientSecret } from "./apple-client-secret";
import { NICKNAME_MAX } from "./config";
import { getSocialProviderAvailability, parseSignupConsents, socialNickname } from "./social-auth-shared";

test("제공자별 모든 필수 환경 변수가 있어야 버튼을 켠다", () => {
  assert.deepEqual(getSocialProviderAvailability({ GOOGLE_CLIENT_ID: "id", APPLE_CLIENT_ID: "id", KAKAO_CLIENT_SECRET: "secret" }), { google: false, kakao: false, apple: false });
  assert.deepEqual(getSocialProviderAvailability({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", KAKAO_CLIENT_ID: "id", KAKAO_CLIENT_SECRET: " " }), { google: true, kakao: false, apple: false });
});

test("필수 동의는 명시적인 true만 허용하고 야간 동의는 마케팅에 종속된다", () => {
  assert.equal(parseSignupConsents({ age: "true", terms: true, privacy: true }), null);
  assert.equal(parseSignupConsents({ age: true, terms: true }), null);
  assert.deepEqual(parseSignupConsents({ age: true, terms: true, privacy: true, night: true }), { age: true, terms: true, privacy: true, marketing: false, night: false });
});

test("소셜 닉네임은 빈 값·긴 이름·이모지에서 기존 길이 계약을 지킨다", () => {
  assert.equal(socialNickname("  "), "아른친구");
  assert.equal(socialNickname("a".repeat(100)), "a".repeat(NICKNAME_MAX));
  const name = socialNickname("a".repeat(NICKNAME_MAX - 1) + "😀");
  assert.equal(name, "a".repeat(NICKNAME_MAX - 1));
});

test("콜백 오류의 대소문자와 외부 복귀 경로를 안전하게 처리한다", () => {
  assert.match(authErrorMessage({ code: "account_not_linked" }), /기존 방식으로 로그인/);
  assert.match(authErrorMessage({ code: "access_denied" }), /취소/);
  assert.equal(authErrorMessage({ code: "ACCOUNT_SUSPENDED", message: "11월 30일까지 이용이 정지됐어요." }), "11월 30일까지 이용이 정지됐어요.");
  assert.equal(safeNext("//evil.test"), "/");
  assert.equal(safeNext("/store/..//evil.test"), "/");
  assert.equal(safeNext("/\t/evil.test"), "/");
  assert.equal(safeNext("/store?tab=history"), "/store?tab=history");
});

test("Apple client secret은 실제 ES256 서명·대상·최대 만료를 만족한다", async () => {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const now = Math.floor(Date.now() / 1000);
  const token = await generateAppleClientSecret({ clientId: "ai.areun.web", teamId: "TESTTEAM", keyId: "TESTKEY", privateKey: (await exportPKCS8(privateKey)).replace(/\n/g, "\\n") }, now);
  const { payload, protectedHeader } = await jwtVerify(token, publicKey, { issuer: "TESTTEAM", audience: "https://appleid.apple.com", subject: "ai.areun.web", algorithms: ["ES256"] });
  assert.equal(protectedHeader.kid, "TESTKEY");
  assert.equal(payload.iat, now);
  assert.equal(payload.exp! - now, 180 * 86400);
  assert.ok(payload.exp! - now < 15_777_000);
});
