import assert from "node:assert/strict";
import { randomUUID, X509Certificate } from "node:crypto";
import { test } from "node:test";
import { rootCertificates } from "node:tls";
import {
  Environment, SignedDataVerifier, VerificationException, VerificationStatus,
} from "@apple/app-store-server-library";
import { app } from "./providers";
import { appleNotice, noticeRealm } from "./notices";

// 결제 서버에 접속하지 않는다. 실제 SDK에서 검증된 알림을 다루는 앱·환경 판정을 그대로 실행한다.
const id = randomUUID();
const appAppleId = 1234567890;
const notice = { signedPayload: "fixture" };
const payload = (environment: Environment, appleId?: number, bundleId = app) => ({
  notificationUUID: id,
  notificationType: "TEST",
  data: { environment, bundleId, appAppleId: appleId },
});

test("Apple V2 알림은 앱과 환경이 검증된 뒤에만 해당 원장에 들어간다", async (t) => {
  const original = process.env.MOBILE_APPLE_SERVER;
  t.after(() => {
    if (original === undefined) delete process.env.MOBILE_APPLE_SERVER;
    else process.env.MOBILE_APPLE_SERVER = original;
  });
  process.env.MOBILE_APPLE_SERVER = JSON.stringify({
    appAppleId, keyId: "ABCDEF1234", issuerId: randomUUID(), signingKey: "-----BEGIN PRIVATE KEY-----fixture",
    rootCertificates: [new X509Certificate(rootCertificates[0]).raw.toString("base64")],
  });
  let value = payload(Environment.PRODUCTION, appAppleId);
  // 이 경계에서만 합성 입력을 준다. verifyAndDecodeNotification과 verifyNotification은 실제 SDK 구현이다.
  const stub = t.mock.method(SignedDataVerifier.prototype as unknown as {verifyJWT: () => Promise<typeof value>},
    "verifyJWT", async () => value);
  await t.test("운영에는 숫자 앱 ID가 일치해야 한다", async () => {
    assert.deepEqual(await appleNotice(notice), { id, kind: "TEST", sandbox: false, proof: null });
    for (const wrong of [undefined, appAppleId + 1]) {
      value = payload(Environment.PRODUCTION, wrong);
      await assert.rejects(appleNotice(notice), VerificationException);
    }
  });
  await t.test("Sandbox는 숫자 앱 ID가 빠져도 같은 번들만 심사 DB로 보낸다", async () => {
    for (const appleId of [undefined, appAppleId]) {
      value = payload(Environment.SANDBOX, appleId);
      const result = await appleNotice(notice);
      assert.deepEqual(result, { id, kind: "TEST", sandbox: true, proof: null });
      assert.equal(noticeRealm(false, result.sandbox, result.kind), "review");
    }
  });
  await t.test("다른 앱·잘못된 숫자 ID·Xcode 환경은 양쪽에서 거부한다", async () => {
    for (const wrong of [
      payload(Environment.SANDBOX, undefined, "org.example.other"),
      payload(Environment.SANDBOX, appAppleId + 1),
      payload(Environment.XCODE, appAppleId),
    ]) {
      value = wrong;
      await assert.rejects(appleNotice(notice), VerificationException);
    }
  });
  await t.test("서명·인증서·일시적 검증 실패는 다른 환경으로 재시도하지 않는다", async () => {
    for (const status of [
      VerificationStatus.VERIFICATION_FAILURE, VerificationStatus.INVALID_CERTIFICATE,
      VerificationStatus.RETRYABLE_VERIFICATION_FAILURE,
    ]) {
      const before = stub.mock.callCount();
      stub.mock.mockImplementationOnce(async () => { throw new VerificationException(status); });
      await assert.rejects(appleNotice(notice), (e) => e instanceof VerificationException && e.status === status);
      assert.equal(stub.mock.callCount(), before + 1);
    }
  });
});
