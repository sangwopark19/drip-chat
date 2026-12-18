import { strict as assert } from "node:assert";
import { test } from "node:test";
import { blankReview, checkReview } from "../../../scripts/mobile/readiness";
import { checksum } from "../../../scripts/mobile/release";

const evidence = (id: string) => Buffer.from("synthetic " + id);
function fixture(stage: "beta" | "rc", os: "ios" | "android") {
  const blank = blankReview(stage, os);
  const build = {
    platform: os,
    appId: stage === "beta" ? "ai.areun.mobile.beta" : "ai.areun.mobile",
    build: 15,
    version: "1.0.0",
    commit: "a".repeat(40),
    sha256: checksum(stage + os),
  };
  return {
    ...blank,
    internal: build,
    selected: { ...build },
    simulation: false,
    physicalInstall: true,
    sharedCritical: 0,
    platformCritical: 0,
    ...(stage === "beta"
      ? {
          targetParticipants: 12,
          isolatedData: true,
          mockPurchasesOnly: true,
          productionChanges: 0,
          externalPurchaseSheets: 0,
        }
      : {
          betaSha256: checksum("beta" + os),
          country: "KR",
          ageRatingChecked: true,
          pricesChecked: true,
          consentsChecked: true,
          login: true,
          chat: true,
          payment: true,
          studio: true,
          reporting: true,
          recovery: true,
        }),
    reports: Object.fromEntries(Object.keys(blank.reports).map((id) => [id, checksum(evidence(id))])),
  };
}
test("V26 내부 시험과 같은 베타만 대조하고 모의 배포와 실제 결제창, 누락·변조를 거부한다", () => {
  const beta = fixture("beta", "ios");
  assert.equal(checkReview(beta, evidence).matched, 26);
  for (const patch of [
    { selected: { ...beta.selected, build: 16 } },
    { selected: { ...beta.selected, platform: "android" } },
    { simulation: true },
    { targetParticipants: 9 },
    { targetParticipants: 21 },
    { productionChanges: 1 },
    { mockPurchasesOnly: false },
    { externalPurchaseSheets: 1 },
    { reports: {} },
    { isolatedData: false },
  ])
    assert.throws(() => checkReview({ ...beta, ...patch }, evidence));
  assert.throws(() => checkReview(beta, (id) => evidence(id === "V07" ? "other" : id)), /V07/);
  assert.throws(() => checkReview(blankReview("beta", "ios"), evidence));
});
test("V27 정식 설치본, 개별 실기기 결과와 공통 결함을 확인하고 베타 파일 재사용을 거절한다", () => {
  const rc = fixture("rc", "android");
  assert.equal(checkReview(rc, evidence).upload, false);
  for (const patch of [
    { betaSha256: rc.selected.sha256 },
    { platformCritical: 1 },
    { sharedCritical: 1 },
    { physicalInstall: false },
    { country: "US" },
    { payment: false },
    { recovery: false },
    { consentsChecked: false },
    { reports: fixture("beta", "android").reports },
  ])
    assert.throws(() => checkReview({ ...rc, ...patch }, evidence));
});

test("직접 제출은 실물·베타 생략을 기록하며 스토어 의무, 가상 기기와 서명 증빙 누락을 거부한다", () => {
  for (const os of ["ios", "android"]) {
    const blank = blankReview("direct", os);
    const row = {
      ...blank, selected: fixture("rc", os as "ios" | "android").selected, simulation: false,
      signingFingerprint: checksum("test"), processingId: "synthetic-only", storeRequirements: "confirmed",
      pricesApproved: true, policiesApproved: true, sharedCritical: 0, platformCritical: 0,
      releaseMode: os === "ios" ? "manual" : "first-publication-approved",
      V27: { physical: "사용자 지시로 생략", untested: ["실기기"],
        checks: Object.fromEntries(["login","chat","payment","studio","reporting","recovery"].map(k => [k, checksum(evidence("V27-" + k))])) },
      reports: Object.fromEntries(Object.keys(blank.reports).map(k => [k, {
        date: "2026-12-18T11:00:00+09:00", environment: "synthetic", build: 15,
        methods: ["automatic", os === "ios" ? "simulator" : "emulator", "signed", "external"],
        result: "passed", sha256: checksum(evidence(k)),
      }])),
    };
    assert.equal(checkReview(row, evidence).matched, 31);
    for (const patch of [{ V26: "passed" }, { physicalInstall: true }, { storeRequirements: "pending" },
      { processingId: "" }, { platformCritical: 1 }, { reports: { ...row.reports, V07: { ...row.reports.V07, methods: ["automatic"] } } },
      { reports: { ...row.reports, V17: { ...row.reports.V17, result: "failed" } } }])
      assert.throws(() => checkReview({ ...row, ...patch }, evidence));
    assert.throws(() => checkReview(row, k => evidence(k === "V27-chat" ? "changed" : k)));
  }
});
