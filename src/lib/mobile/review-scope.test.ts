import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { db, getDb, inReview, runReview, type Database } from "@/db";
import { reviewProof, reviewRequest, sessionProof } from "./review-scope";

test("심사 경로는 서버 발급 서명과 DB 문맥이 모두 있어야 하며 동시 일반 요청으로 새지 않는다", async () => {
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
  const isolated = {} as Database;
  const salt = randomBytes(32);
  const token = await runReview(isolated, async () => {
    assert.equal(inReview(), true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(getDb(), isolated);
    return sessionProof(salt);
  });
  assert.throws(() => runReview(db, () => null));
  assert.equal(inReview(), false);
  assert.equal(reviewProof(token), true);
  assert.equal(reviewProof(sessionProof(salt)), false);
  assert.equal(reviewProof((token[0] === "a" ? "b" : "a") + token.slice(1)), false);
  const url = "https://m.areun.ai";
  assert.equal(await reviewRequest(new Request(url, { headers: { "x-realm": "review" } }), "/rooms"), false);
  assert.equal(await reviewRequest(new Request(url, { headers: { authorization: "Bearer " + token } }), "/rooms"), true);
  assert.equal(await reviewRequest(new Request(url, { headers: { cookie: "__Host-areun-view=" + token } }), "/rooms"), true);
  for (const [path, key] of [["/auth/revoke", "revokeToken"], ["/auth/refresh", "refresh"], ["/views/redeem", "ticket"]]) {
    const request = new Request(url, { method: "POST", body: JSON.stringify({ [key]: token }) });
    assert.equal(await reviewRequest(request, path), true);
    assert.deepEqual(await request.json(), { [key]: token });
  }
});
