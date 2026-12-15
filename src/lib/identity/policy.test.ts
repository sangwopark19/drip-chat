import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adultVerificationExpiresAt,
  canStartAdultVerification,
  creatorAccess,
  decideVerificationOutcome,
  isAdultByBirthDate,
  isAdultVerificationValid,
  normalizeBirthDate,
} from "@/lib/identity/policy";

const DAY = 86_400_000;

describe("isAdultByBirthDate", () => {
  it("만 19세 생일 당일부터 성인으로 본다", () => {
    assert.equal(isAdultByBirthDate("2007-10-23", "2026-10-23"), true);
    assert.equal(isAdultByBirthDate("2007-10-24", "2026-10-23"), false);
  });

  it("연 나이로는 19세여도 생일 전이면 미성년이다(민법 성년 기준)", () => {
    assert.equal(isAdultByBirthDate("2007-12-31", "2026-10-23"), false);
    assert.equal(isAdultByBirthDate("2007-01-01", "2026-10-23"), true);
  });

  it("2월 29일생은 평년에는 3월 1일부터 성인이다", () => {
    assert.equal(isAdultByBirthDate("2008-02-29", "2027-02-28"), false);
    assert.equal(isAdultByBirthDate("2008-02-29", "2027-03-01"), true);
  });
});

describe("normalizeBirthDate", () => {
  it("업체 형식(YYYYMMDD)과 YYYY-MM-DD를 받아 달력에 있는 날짜만 돌려준다", () => {
    assert.equal(normalizeBirthDate("19950324"), "1995-03-24");
    assert.equal(normalizeBirthDate(" 1995-03-24 "), "1995-03-24");
    assert.equal(normalizeBirthDate("19950230"), null);
    assert.equal(normalizeBirthDate(""), null);
    assert.equal(normalizeBirthDate(null), null);
  });
});

describe("성인 인증 유효 기간", () => {
  const verifiedAt = new Date("2026-10-23T03:00:00.000Z");

  it("확인 시각부터 12개월 뒤에 끝난다", () => {
    assert.equal(adultVerificationExpiresAt(verifiedAt).toISOString(), "2027-10-23T03:00:00.000Z");
    assert.equal(adultVerificationExpiresAt(new Date("2026-01-31T15:00:00.000Z")).toISOString(), "2027-01-31T15:00:00.000Z");
  });

  it("2월 29일에 인증하면 다음 해 2월 28일에 끝난다(Postgres interval '1 year'와 같음)", () => {
    const leap = new Date("2024-02-29T03:00:00.000Z");
    assert.equal(adultVerificationExpiresAt(leap).toISOString(), "2025-02-28T03:00:00.000Z");
    assert.equal(isAdultVerificationValid(leap, new Date("2025-02-28T03:00:01.000Z")), false);
  });

  it("1년 안이면 유효하고 지나면 다시 확인해야 한다", () => {
    assert.equal(isAdultVerificationValid(null), false);
    assert.equal(isAdultVerificationValid(verifiedAt, new Date(verifiedAt.getTime() + 364 * DAY)), true);
    assert.equal(isAdultVerificationValid(verifiedAt, new Date("2027-10-23T03:00:01.000Z")), false);
  });

  it("인증 전·만료 뒤·만료 30일 전부터만 다시 본인확인을 시작할 수 있다", () => {
    assert.equal(canStartAdultVerification(null), true);
    assert.equal(canStartAdultVerification(verifiedAt, new Date(verifiedAt.getTime() + DAY)), false);
    assert.equal(canStartAdultVerification(verifiedAt, new Date("2027-09-24T03:00:00.000Z")), true);
    assert.equal(canStartAdultVerification(verifiedAt, new Date("2027-09-22T03:00:00.000Z")), false);
    assert.equal(canStartAdultVerification(verifiedAt, new Date("2028-01-01T00:00:00.000Z")), true);
  });
});

describe("decideVerificationOutcome", () => {
  const base = {
    purpose: "adult" as const,
    birthDate: "1995-03-24",
    today: "2026-10-23",
    identityHash: "hash-a",
    provider: "nice",
    account: { identityHash: null, identityProvider: null },
    takenByOther: false,
  };

  it("처음 인증하는 성인은 인증한다", () => {
    assert.equal(decideVerificationOutcome(base), "verified");
  });

  it("제작자 본인인증은 만 14세 생일부터 가능하고 성인 인증과 구분한다", () => {
    const teen = { ...base, birthDate: "2012-10-23" };
    assert.equal(decideVerificationOutcome({ ...teen, purpose: "creator" }), "verified");
    assert.equal(decideVerificationOutcome({ ...teen, purpose: "creator", today: "2026-10-22" }), "minor");
    assert.equal(decideVerificationOutcome(teen), "minor");
  });

  it("만 19세 미만은 다른 조건보다 먼저 거절한다", () => {
    assert.equal(decideVerificationOutcome({ ...base, birthDate: "2008-01-01", takenByOther: true }), "minor");
  });

  it("같은 업체로 인증했던 계정은 처음 명의로만 다시 인증한다", () => {
    const account = { identityHash: "hash-b", identityProvider: "nice" };
    assert.equal(decideVerificationOutcome({ ...base, account }), "mismatch");
    assert.equal(decideVerificationOutcome({ ...base, account: { ...account, identityHash: "hash-a" } }), "verified");
  });

  it("업체가 바뀌어 DI가 달라진 경우는 명의 불일치로 보지 않는다", () => {
    assert.equal(decideVerificationOutcome({ ...base, account: { identityHash: "old", identityProvider: "mock" } }), "verified");
  });

  it("같은 명의로 인증한 다른 계정이 있으면 거절한다", () => {
    assert.equal(decideVerificationOutcome({ ...base, takenByOther: true }), "duplicate");
  });
});

describe("첫 작품과 정산에 필요한 본인확인", () => {
  const fresh = { adultVerifiedAt: null, creatorVerifiedAt: null, creatorVerificationDeferred: false };
  it("신규 미인증 계정은 제작·정산 모두 막고 도입 전 저장한 계정은 제작만 연다", () => {
    assert.deepEqual(creatorAccess(fresh), { canCreateCharacter: false, identityVerified: false });
    assert.deepEqual(creatorAccess({ ...fresh, creatorVerificationDeferred: true }), { canCreateCharacter: true, identityVerified: false });
  });
  it("성인 콘텐츠 유효기간이 끝나도 이전 휴대폰 본인확인을 인정한다", () => {
    const adultVerifiedAt = new Date("2020-01-01");
    assert.equal(isAdultVerificationValid(adultVerifiedAt, new Date("2026-01-01")), false);
    assert.deepEqual(creatorAccess({ ...fresh, adultVerifiedAt }), { canCreateCharacter: true, identityVerified: true });
  });
});
