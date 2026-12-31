import assert from "node:assert/strict";
import { test } from "node:test";
import { findPolicy, findPreviousPolicy, POLICIES } from "./index";
import { MOBILE_POLICY_DATE, mobileReminder, mobileSection } from "./mobile";
import { privacy as privacyBeforeAds } from "./previous/privacy-2026-12-11";
import { AD_MEASUREMENT_EFFECTIVE_DATE, ADULT_VIEW_EFFECTIVE_DATE, FORTUNE_EFFECTIVE_DATE, OVERHAUL_EFFECTIVE_DATE, PROMOTION_EFFECTIVE_DATE } from "./types";

test("신규 앱 구매 조건은 현행·예정 약관에 똑같이 보이고 기존 시행일과 홍보 조항은 그대로다", () => {
  assert.equal(MOBILE_POLICY_DATE, "2026-12-22");
  for (const slug of ["terms", "creator"]) {
    const current = findPreviousPolicy(slug)!;
    const future = findPolicy(slug)!;
    assert.equal(current.effectiveDate, slug === "terms" ? ADULT_VIEW_EFFECTIVE_DATE : OVERHAUL_EFFECTIVE_DATE);
    assert.equal(future.effectiveDate, PROMOTION_EFFECTIVE_DATE);
    const app = mobileSection(current, true);
    assert.ok(app);
    assert.deepEqual(app, mobileSection(future, false));
    assert.match(JSON.stringify(app), /6개월간.*5%를 플로린/);
    assert.match(JSON.stringify(app), /웹에서 충전한 유료 크라운만/);
    assert.equal(mobileSection({ ...current, effectiveDate: "2026-11-03" }, true), undefined);
    assert.equal(current.sections.filter(s => mobileReminder(slug, s.title)).length, slug === "terms" ? 2 : 1);
  }
});

test("웹과 신규 Play 유료분만 1년·연장형이며 무기한 지급분은 소멸 대상에서 제외한다", () => {
  const app = mobileSection(findPolicy("terms")!, false)!;
  const table = app.blocks.find(b => typeof b === "object" && "rows" in b);
  assert.ok(table && typeof table === "object" && "rows" in table);
  assert.deepEqual(table.rows, [
    ["웹", "충전일부터 1년, 연장하면 최장 5년", "가능"],
    ["Google Play 신규 구매", "충전일부터 1년, 연장하면 최장 5년", "불가"],
    ["Apple App Store", "기한 없음", "불가"],
    ["기존 무기한 Google Play 구매", "기한 없음", "불가"],
  ]);
  const text = JSON.stringify(app);
  for (const phrase of ["만 19세", "만료 30일 전", "기본 보너스는 기한이 없어요", "만료가 가까운 순서", "구매 복구", "30일 이용권", "청약철회"]) {
    assert.ok(text.includes(phrase), phrase);
  }
});

test("현행과 예정 개인정보처리방침에만 앱 구매·AI·알림·보유 안내가 표시된다", () => {
  const privacy = findPolicy("privacy")!;
  const current = findPreviousPolicy("privacy")!;
  assert.equal(privacy.effectiveDate, FORTUNE_EFFECTIVE_DATE);
  assert.equal(current.effectiveDate, AD_MEASUREMENT_EFFECTIVE_DATE);
  const text = JSON.stringify(mobileSection(privacy, false));
  for (const phrase of ["기기 알림 토큰", "거래 식별값", "팔로우", "APNs", "FCM", "Venice.ai", "iOS 앱에서는 처음 보내기 전에 동의", "기능마다 끌 수", "야간", "파기", "기기 운영체제"]) {
    assert.ok(text.includes(phrase), phrase);
  }
  assert.deepEqual(mobileSection(current, true), mobileSection(privacy, false));
  assert.equal(mobileSection(privacyBeforeAds, true), undefined);
  assert.deepEqual(POLICIES.filter(p => mobileSection(p, false)).map(p => p.slug), ["terms", "privacy", "creator"]);
});
