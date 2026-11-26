import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cleanSignupRef, signupRefFromCookie } from "./signup-ref";

describe("유입 코드", () => {
  test("영문 소문자·숫자·하이픈만 받고 대문자는 소문자로 바꾼다", () => {
    assert.equal(cleanSignupRef("hub-x"), "hub-x");
    assert.equal(cleanSignupRef(" Hub-X "), "hub-x");
    assert.equal(cleanSignupRef("a"), "a");
  });

  test("형식이 아니면 빈 글이다", () => {
    for (const bad of ["", "-hub", "hub-", "hub x", "허브", "a".repeat(25), "<script>", 12, null, undefined]) {
      assert.equal(cleanSignupRef(bad), "");
    }
  });

  test("Cookie 헤더에서 유입 코드만 꺼낸다", () => {
    assert.equal(signupRefFromCookie("drip_ref=ABCD; areun_src=hub-x; theme=dark"), "hub-x");
    assert.equal(signupRefFromCookie("xareun_src=other; drip_ref=ABCD"), "");
    assert.equal(signupRefFromCookie("areun_src=%E0%A4%A"), "");
    assert.equal(signupRefFromCookie("areun_src=bad%20value"), "");
    assert.equal(signupRefFromCookie(null), "");
  });
});
