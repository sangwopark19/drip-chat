import assert from "node:assert/strict";
import { test } from "node:test";
import { browserCode } from "./policy";

test("인증 복귀는 순서와 출처, 단일 코드, 원래 요청의 state가 모두 일치해야 한다", () => {
  const origin = "https://mobile.example.invalid";
  const state = "a".repeat(32);
  const code = "b".repeat(43);
  const url = origin + "/return#code=" + code + "&state=" + state;
  assert.equal(browserCode(url, origin, state), code);
  for (const bad of [
    url + "&state=" + state,
    url + "&next=/me/earnings",
    url.replace("/return", "/me/donations"),
    url.replace("#", "?"),
    url.replace("https:", "http:"),
    url.replace("/return", ":443/return"),
    url.replace("/return", ".evil.invalid/return"),
    url.replace("return", "%72eturn"),
    url.replace("code=", "code=_"),
    url.replace(state, "c".repeat(32)),
  ]) {
    assert.equal(browserCode(bad, origin, state), null);
  }
});
