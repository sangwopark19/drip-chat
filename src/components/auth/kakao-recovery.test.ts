import assert from "node:assert/strict";
import { test } from "node:test";
import { preferKakaoWeb, rememberKakaoFailure } from "./kakao-recovery";

test("실행 실패 후 같은 탭에 만료 시각만 10분간 보관한다", () => {
  const records = new Map<string, string>();
  const tab = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  };
  assert.equal(preferKakaoWeb(tab, 1000), false);
  rememberKakaoFailure(tab, 1000);
  assert.deepEqual([...records.values()], ["601000"]);
  assert.equal(preferKakaoWeb(tab, 600999), true);
  assert.equal(preferKakaoWeb(tab, 601000), false);
  assert.equal(records.size, 0);
  rememberKakaoFailure(tab, 9000);
  assert.equal(preferKakaoWeb(tab, 8000), false);
  assert.equal(records.size, 0);
});

test("탭 저장소가 차단되거나 손상되어도 로그인을 막지 않는다", () => {
  const deny = () => { throw new Error("denied"); };
  const tab = { getItem: deny, setItem: deny, removeItem: deny };
  assert.doesNotThrow(() => rememberKakaoFailure(tab));
  assert.equal(preferKakaoWeb(tab), false);
  assert.equal(preferKakaoWeb({ ...tab, getItem: () => "bad" }), false);
});
