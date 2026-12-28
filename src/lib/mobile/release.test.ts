import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  checksum,
  parseRelease,
  prepare,
  requiredChecks,
  simulate,
  validateEvidence,
  verifyPlan,
} from "../../../scripts/mobile/release";

const sha = "abcd".repeat(10);
const common = ["--sha", sha, "--profile", "beta", "--version", "1.0.0", "--platform", "both"];
const plan = () =>
  prepare(
    {
      id: randomUUID(),
      sha,
      version: "1.0.0",
      profile: "beta",
      lockHash: checksum("pnpm-lock"),
    },
    ["ios", "android"],
    (os) => (os === "ios" ? 9 : 12),
  );

test("내부 배포는 모의 또는 계획만 수락하고 외부 트랙·중복 옵션·잘못된 SHA를 거절한다", () => {
  assert.deepEqual(parseRelease([...common, "--dry-run"]).platforms, ["ios", "android"]);
  assert.deepEqual(
    parseRelease(["--resume", randomUUID(), "--platform", "android", "--upload-only", "--simulate"]).platforms,
    ["android"],
  );
  for (const input of [
    common,
    [...common, "--dry-run", "--simulate"],
    [...common, "--simulate", "--track", "production"],
    [...common, "--simulate", "--platform", "ios"],
    [...common, "--simulate", "--resume", randomUUID()],
    [...common, "--simulate", "--upload-only"],
    [...common, "--simulate", "--fault", "external:absent"],
    [...common.slice(0, -2), "--dry-run"],
    ["--resume", "../records", "--platform", "ios", "--upload-only", "--simulate"],
    [...common.with(1, "HEAD"), "--dry-run"],
    [...common.with(3, "production"), "--simulate"],
  ])
    assert.throws(() => parseRelease(input));
});

test("대상 SHA·필수 검사·서명 유효기간·목적지·산출물 해시 불일치 시 전송 0회", () => {
  const checks = Object.fromEntries(requiredChecks.map((name) => [name, { sha, passed: true }]));
  const evidence = { onMain: true, sha, checks, validUntil: 100 };
  validateEvidence(evidence, 99);
  for (const patch of [
    { onMain: false },
    { sha: "1234".repeat(10) },
    { validUntil: 99 },
    { checks: {} },
    { checks: { ...checks, [requiredChecks[1]]: { sha, passed: false } } },
  ])
    assert.throws(() => validateEvidence({ ...evidence, ...patch }, 99));
  const test = plan();
  assert.deepEqual(
    test.artifacts.map((a) => a.build),
    [10, 13],
  );
  for (const patch of [
    { destination: undefined },
    { destination: "production" },
    { destination: "testflight-internal" },
    { appId: "ai.areun.mobile" },
    { server: "external.invalid" },
    { fingerprint: checksum("other") },
    { version: "2.0.0" },
    { sha256: checksum("different") },
    { build: 14 },
  ]) {
    assert.throws(() => verifyPlan({ ...test, artifacts: [{ ...test.artifacts[1], ...patch }] }));
  }
  assert.throws(() => verifyPlan({ ...test, profile: "rc" }));
  assert.throws(() => verifyPlan({ ...test, lockHash: checksum("different") }));
  assert.equal(test.artifacts[1].attempts, 0);
});

test("플랫폼별 성공 유지, 처리 중·응답 유실은 조회만, 미접수 증거가 있을 때만 재시도한다", () => {
  for (const fault of ["absent", "lost", "processing"]) {
    const test = plan();
    const log: string[] = [];
    simulate(test, ["ios", "android"], (p) => log.push(JSON.stringify(p)), "android:" + fault);
    const [ios, android] = test.artifacts;
    assert.equal(ios.state, "installable");
    assert.equal(android.state, fault === "processing" ? "processing" : "unknown");
    const saved = verifyPlan(JSON.parse(log.at(-1)!));
    simulate(saved, ["android"], () => {});
    simulate(saved, ["ios", "android"], () => {
      assert.fail("완료한 플랫폼 재실행");
    });
    assert.deepEqual(saved.artifacts[0], ios);
    assert.equal(saved.artifacts[1].attempts, fault === "absent" ? 2 : 1);
    assert.equal(saved.artifacts[1].state, "installable");
    const lost = log
      .map((item) => verifyPlan(JSON.parse(item)))
      .find((p) => p.artifacts[1].state === "unknown" && p.artifacts[1].lastObserved === "unknown")!;
    simulate(lost, ["android"], () => {
      assert.fail("미접수 확인 전 재실행");
    });
    assert.equal(lost.artifacts[1].attempts, 1);
  }
});

test("개발 빌드는 기존 플랫폼 폴더 보존, Debug·시뮬레이터 전용, 배포와 승격 옵션 금지", async () => {
  const { developmentPlan } = await import("../../../scripts/mobile/development");
  const plan = developmentPlan(["--platform", "both", "--dry-run"], (os) => os === "ios", "arm64");
  assert.equal(plan.dryRun, true);
  assert.equal(plan.appId, "ai.areun.mobile.dev");
  assert.deepEqual(
    plan.steps.map((s) => s.command),
    ["bundle", "xcodebuild", "pnpm", "./gradlew"],
  );
  assert.ok(plan.steps[1].args.includes("CODE_SIGN_IDENTITY=-"));
  assert.ok(plan.steps[1].args.includes("iphonesimulator"));
  assert.ok(plan.steps[3].args.includes(":app:assembleDebug"));
  assert.deepEqual(plan.steps[2].args, ["exec", "expo", "prebuild", "--no-install", "--platform", "android"]);
  assert.doesNotMatch(JSON.stringify(plan), /--clean|archive|Release|upload/i);
  assert.deepEqual(
    developmentPlan(["--platform", "ios", "--build"], () => true).steps.map((s) => s.command),
    ["bundle", "xcodebuild"],
  );
  for (const flags of [["--build", "--dry-run"], ["--clean"], ["--profile", "rc"], [], ["--upload-only"]]) {
    assert.throws(() => developmentPlan(["--platform", "ios", ...flags], () => true));
  }
});

test("개발 빌드는 갓 만든 iOS 프로젝트의 따옴표 붙은 앱 ID를 받고 다른 앱 ID는 거절", async () => {
  const { checkAppId } = await import("../../../scripts/mobile/development");
  const ios = (...ids: string[]) => ids.map((id) => `PRODUCT_BUNDLE_IDENTIFIER = ${id};`).join("\n");
  checkAppId("ios", ios('"ai.areun.mobile.dev"', '"ai.areun.mobile.dev"'));
  checkAppId("ios", ios("ai.areun.mobile.dev"));
  checkAppId("android", "applicationId 'ai.areun.mobile.dev'");
  for (const source of ["", ios('"ai.areun.mobile"'), ios("ai.areun.mobile"), ios('"ai.areun.mobile.dev"', '"ai.areun.mobile"')]) {
    assert.throws(() => checkAppId("ios", source));
  }
  assert.throws(() => checkAppId("android", "applicationId 'ai.areun.mobile'"));
});

test("정식 앱은 인증 복귀 링크와 탈퇴 고지를 유지하고 웹 전용 메뉴·경로가 섞인 번들을 거부한다", async () => {
  const { checkAppLinks, checkReaderApp, inspectBundle } = await import("../../../scripts/mobile/bundle-checks.mjs");
  const config = {
    ios: { associatedDomains: ["applinks:m.areun.ai"] },
    android: { intentFilters: [{
      action: "VIEW", autoVerify: true, category: ["BROWSABLE", "DEFAULT"],
      data: [{ scheme: "https", host: "m.areun.ai", path: "/return" }],
    }] },
  };
  checkAppLinks(config);
  config.android.intentFilters[0].data[0].path = "/me/earnings";
  assert.throws(() => checkAppLinks(config));
  const app = Buffer.from("https://m.areun.ai /auth/exchange /purchases/sync 미지급 수익 정산은 자동으로 처리되지 않아요.");
  inspectBundle(app);
  for (const encoding of ["utf8", "utf16le"] as const) {
    const notice = Buffer.from("남은 플로린 ", encoding);
    checkReaderApp(notice, "Account.tsx");
    assert.throws(() => checkReaderApp(notice, "Wallet.tsx"));
    inspectBundle(Buffer.concat([app, notice]));
    assert.throws(() => inspectBundle(Buffer.concat([app, notice, Buffer.from("플로린 교환", encoding)])));
  }
  for (const marker of ["/earnings", "/confirmations", "/payouts", "/donations", "플로린", "후원", "정산 신청"]) {
    for (const encoding of ["utf8", "utf16le"] as const) {
      assert.throws(() => inspectBundle(Buffer.concat([app, Buffer.from(marker, encoding)])));
    }
  }
});
