import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FEEDBACK_DAILY_KB,
  feedbackQuotaKey,
  formatKb,
  isOwnUploadKey,
  nextKstMidnight,
  toKb,
  uploadAccountKind,
  uploadDailyLimitKb,
  uploadQuotaKey,
  uploadQuotaMessage,
  uploadReceiptKey,
} from "./upload-limits";

/* 하루 업로드 한도 규칙. 실행: pnpm test */

describe("계정 종류별 하루 업로드 한도", () => {
  it("제작자 등급·파운딩(활동·휴식)·클로즈베타 선정·운영자는 제작자, 그 밖은 일반 계정이다", () => {
    const base = { role: "user", creatorGrade: "none" };
    assert.equal(uploadAccountKind(base), "member");
    assert.equal(uploadAccountKind({ ...base, creatorGrade: "sprout" }), "creator");
    assert.equal(uploadAccountKind({ ...base, foundingStatus: "active" }), "creator");
    assert.equal(uploadAccountKind({ ...base, foundingStatus: "resting" }), "creator");
    assert.equal(uploadAccountKind({ ...base, foundingStatus: "revoked" }), "member");
    assert.equal(uploadAccountKind({ ...base, betaCreator: true }), "creator");
    assert.equal(uploadAccountKind({ ...base, role: "admin" }), "creator");
  });

  it("제작자 200MB, 일반 50MB, 피드백 첨부는 따로 20MB (KB 단위)", () => {
    assert.equal(uploadDailyLimitKb("creator"), 200 * 1024);
    assert.equal(uploadDailyLimitKb("member"), 50 * 1024);
    assert.equal(FEEDBACK_DAILY_KB, 20 * 1024);
    assert.notEqual(feedbackQuotaKey("u1", "2026-12-04"), uploadQuotaKey("u1", "2026-12-04"));
    assert.equal(uploadQuotaKey("u1", "2026-12-04"), "upload-kb:u1:2026-12-04");
    assert.equal(uploadReceiptKey("u/u1/a.png"), "upload-file:u/u1/a.png");
    assert.equal(toKb(1), 1);
    assert.equal(toKb(2048), 2);
    assert.equal(toKb(2049), 3);
  });
});

describe("한국 시간 자정과 한도 문구", () => {
  it("다음 한국 시간 자정을 돌려준다", () => {
    assert.equal(nextKstMidnight(new Date("2026-12-04T23:59:59+09:00")).toISOString(), "2026-12-04T15:00:00.000Z");
    assert.equal(nextKstMidnight(new Date("2026-12-05T00:00:00+09:00")).toISOString(), "2026-12-05T15:00:00.000Z");
    assert.equal(nextKstMidnight(new Date("2026-12-04T08:00:00Z")).toISOString(), "2026-12-04T15:00:00.000Z");
  });

  it("남은 용량을 알려 주고 자정에 다시 채워진다고 안내한다", () => {
    assert.equal(formatKb(800), "800KB");
    assert.equal(formatKb(1024), "1MB");
    assert.equal(formatKb(3300), "3.2MB");
    assert.equal(uploadQuotaMessage(0), "오늘 올릴 수 있는 용량을 다 썼어요. 밤 12시에 다시 채워져요.");
    assert.equal(uploadQuotaMessage(-5), "오늘 올릴 수 있는 용량을 다 썼어요. 밤 12시에 다시 채워져요.");
    assert.match(uploadQuotaMessage(3300), /남은 업로드 용량은 3\.2MB.*밤 12시에 다시 채워져요/);
  });
});

describe("내 업로드 파일 키", () => {
  it("u/<계정>/ 바로 아래 파일만 내 업로드로 본다", () => {
    assert.equal(isOwnUploadKey("u/me/abc.png", "me"), true);
    assert.equal(isOwnUploadKey("u/other/abc.png", "me"), false);
    assert.equal(isOwnUploadKey("u/me/", "me"), false);
    assert.equal(isOwnUploadKey("u/me/x/abc.png", "me"), false);
    assert.equal(isOwnUploadKey("gen/me/abc.png", "me"), false);
    assert.equal(isOwnUploadKey("u/mex/abc.png", "me"), false);
  });
});
