import assert from "node:assert/strict";
import { test } from "node:test";
import type { Summary } from "@/lib/queries/analytics-summary";
import { change, share, summaryText } from "./summary-text";

const now = new Date("2026-12-29T08:00:00Z");
const base: Summary = {
  period: "7", from: "2026-12-23", end: "2026-12-29", visitors: 1200, affiliate: 0, trials: 90, signups: 30, chatted: 20,
  money: { buyers: 2, orders: 3, revenue: 3000, fresh: 1, outside: 0 },
  sources: [
    { source: "meta_ad", visitors: 1100, signups: 25, ad: true, spend: 500000, cpa: 20000 },
    { source: "direct", visitors: 100, signups: 5, ad: false, spend: null, cpa: null },
  ],
  daily: [], before: { visitors: 1000, signups: 30, revenue: 5000 },
  ads: { spend: 500000, signups: 25, cpa: 20000, incomplete: false, last: "2026-12-29", overall: 16667 },
  measured: { visits: true, trials: true },
};

test("보고 문장은 화면의 숫자와 직전 기간 차이를 그대로 적는다", () => {
  assert.equal(summaryText(base, now), [
    "아른 방문·가입 최근 7일 (2026.12.23~2026.12.29)",
    "- 방문자 1,200명 (직전 7일보다 +200명)",
    "- 가입 30명 (직전 7일과 같음)",
    "- 매출 3,000원 (직전 7일보다 −2,000원), 결제 회원 2명",
    "- 유튜브·메타 광고비 500,000원, 광고로 온 가입 25명, 가입 1명당 20,000원",
    "- 들어온 곳 메타 광고 1,100명, 직접 방문·출처 모름 100명",
    "2026.12.29 17:00 기준",
  ].join("\n"));
});

test("받지 못한 틱톡 광고비와 일부만 기록된 방문을 보고 문장에도 밝힌다", () => {
  const text = summaryText({
    ...base, period: "all", from: "2026-11-14", before: null, measured: { visits: false, trials: false }, affiliate: 6658,
    sources: [{ source: "tiktok_ad", visitors: 900, signups: 0, ad: true, spend: null, cpa: null }, ...base.sources],
    ads: { ...base.ads, incomplete: true, cpa: null, overall: null },
  }, now);
  assert.match(text, /광고비 500,000원 \(일부 누락\), 광고로 온 가입 25명\n- 틱톡 광고비는 아직 받지 못해 빠져 있음/);
  assert.match(text, /- 틱톡 제휴 앱에서 온 6,658명은 방문자에서 뺌/);
  assert.match(text, /- 2026\.12\.11 전 방문자는 일부만 기록됨/);
  assert.doesNotMatch(text, /보다|1명당/);
});

test("비교할 수 없는 값과 30명보다 적은 분모는 만들지 않는다", () => {
  assert.equal(change({ ...base, before: { visitors: null, signups: 1, revenue: 0 } }, "visitors"), null);
  assert.equal(share(3, 29), null);
  assert.equal(share(3, 30), "10.0%");
});
