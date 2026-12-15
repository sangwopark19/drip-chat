import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bannerHasText, bannerTitleIssue } from "./banner-text";

describe("bannerHasText", () => {
  it("모든 글자 칸이 비면 그림만 보여 준다", () => {
    assert.equal(
      bannerHasText({ label: "", title: "", subtitle: "", tags: [] }),
      false,
    );
    assert.equal(
      bannerHasText({ label: " ", title: "  ", subtitle: "", tags: [] }),
      false,
    );
  });
  it("한 칸이라도 있으면 글자를 얹는다", () => {
    assert.equal(
      bannerHasText({ label: "EVENT", title: "", subtitle: "", tags: [] }),
      true,
    );
    assert.equal(
      bannerHasText({
        label: "",
        title: "크리스마스 공모전",
        subtitle: "",
        tags: [],
      }),
      true,
    );
    assert.equal(
      bannerHasText({
        label: "",
        title: "",
        subtitle: "",
        tags: ["크리스마스"],
      }),
      true,
    );
  });
});

describe("bannerTitleIssue", () => {
  const img = "https://example.com/a.jpg";
  it("제목이 있으면 종류와 상관없이 통과", () => {
    for (const type of ["hero", "strip", "popup"])
      assert.equal(
        bannerTitleIssue({ type, title: "제목", imageUrl: null }),
        null,
      );
  });
  it("상단 캐러셀은 그림이 있으면 제목을 비울 수 있다", () => {
    assert.equal(
      bannerTitleIssue({ type: "hero", title: "", imageUrl: img }),
      null,
    );
  });
  it("상단 캐러셀이라도 그림이 없으면 제목이 있어야 한다", () => {
    assert.match(
      bannerTitleIssue({ type: "hero", title: " ", imageUrl: null }) ?? "",
      /그림/,
    );
  });
  it("띠 배너와 진입 팝업은 제목이 있어야 한다", () => {
    assert.equal(
      bannerTitleIssue({ type: "strip", title: "", imageUrl: img }),
      "제목을 입력하세요",
    );
    assert.equal(
      bannerTitleIssue({ type: "popup", title: "", imageUrl: img }),
      "제목을 입력하세요",
    );
  });
});
