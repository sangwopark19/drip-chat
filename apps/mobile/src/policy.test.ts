import { test } from "node:test";
import assert from "node:assert/strict";
import { AppLock, coveredByTerms, needsUnlock, sceneAfterLogin, SessionQueue, uuid7 } from "./policy";

test("장면 선택은 같은 설치의 일반 로그인에서만 이어지고 심사 영역 전환과 탈퇴 대기 시 폐기된다", () => {
  const pending = "guest-selection";
  assert.equal(sceneAfterLogin(pending, { scope: "member" }), pending);
  assert.equal(sceneAfterLogin(pending, { scope: "member", installProof: "isolated" }), undefined);
  assert.equal(sceneAfterLogin(pending, { scope: "withdrawal" }), undefined);
  assert.equal(sceneAfterLogin(undefined, { scope: "member" }), undefined);
});

test("59초, 60초, 시간 역행, 첫 실행", () => {
  assert.deepEqual(
    [1, 60000, 60001, 0, null].map((t) => needsUnlock(true, t, 60000)),
    [false, false, true, true, true],
  );
  assert.ok(!needsUnlock(false, null, 0));
  assert.match(uuid7(new Uint8Array(16)), /^[0-9a-f]{8}-[0-9a-f]{4}-7...-8...-.{12}$/);
});

test("초기 인증 취소·inactive·즉시 재시도에서 화면을 열지 않는다", () => {
  const lock = new AppLock();
  lock.leave(100);
  assert.equal(lock.check(true, 101), true);
  lock.leave(102);
  assert.equal(lock.check(true, 103), true);
  assert.equal(lock.check(true, 104), true);
  lock.unlocked();
  lock.leave(200);
  assert.equal(lock.check(true, 60199), false);
  assert.equal(lock.check(true, 60200), true);
  lock.leave(60201);
  assert.equal(lock.check(true, 60201), true);
  lock.unlocked();
  lock.leave(60250);
  assert.equal(lock.check(true, 60251), false);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("로그아웃 중에는 새 갱신이 폐기 기록을 기다리고 이전 결과를 재사용하지 않는다", async () => {
  const queue = new SessionQueue<string>();
  const start = deferred<boolean>(),
    old = deferred<string>(),
    cleared = deferred<boolean>(),
    next = deferred<string>();
  const pending = queue.refresh(async () => {
    start.resolve(true);
    return old.promise;
  });
  await start.promise;
  assert.equal(
    queue.refresh(async () => "duplicate"),
    pending,
  );
  const signOut = queue.clear(async () => {
    await cleared.promise;
  });
  let reads = 0;
  const fresh = queue.refresh(async (epoch) => {
    assert.equal(epoch, 1);
    reads++;
    return next.promise;
  });
  old.resolve("이전 계정");
  await assert.rejects(pending, /expired/);
  assert.equal(reads, 0);
  cleared.resolve(true);
  await signOut;
  assert.equal(
    queue.refresh(async () => "duplicate"),
    fresh,
  );
  next.resolve("새 계정");
  assert.equal(await fresh, "새 계정");
  assert.equal(reads, 1);
});

test("로그인 도중 복귀하면 게스트 재발급을 막고 로그아웃 저장 실패 시 재로그인을 차단한다", async () => {
  const queue = new SessionQueue<string>();
  const guest = deferred<string>();
  const first = queue.refresh(() => guest.promise);
  const login = queue.transition(async () => "회원");
  assert.equal(
    queue.refresh(async () => "다른 계정"),
    login,
  );
  guest.resolve("게스트");
  assert.equal(await first, "게스트");
  assert.equal(await login, "회원");
  await assert.rejects(
    queue.clear(async () => {
      throw Error("vault");
    }),
    /vault/,
  );
  await assert.rejects(
    queue.refresh(async () => "이전 계정"),
    /vault/,
  );
  await queue.clear(async () => {});
  assert.equal(await queue.refresh(async () => "게스트"), "게스트");
});
test("Android sourceOrigin은 허용 문서를 다 읽고 탐색이 멈춘 동안만 인정한다", async () => {
  const { bridgeDocument } = await import("./policy");
  const origin = "http://127.0.0.1:3817",
    doc = origin + "/m/bootstrap";
  for (const url of [origin, origin + "/", doc]) assert.equal(bridgeDocument("android", origin, doc, url), doc);
  for (const url of [origin + ":443", origin + "/m", origin + "?next=x", "null", "file://"])
    assert.equal(bridgeDocument("android", origin, doc, url), null);
  assert.equal(bridgeDocument("ios", origin, doc, origin), null);
  assert.equal(bridgeDocument("android", origin, null, origin), null);
  assert.equal(bridgeDocument("android", origin, origin + "/m", origin), null);
});

test("약관 동의로 아직 고르지 않은 AI 기능만 켠다", () => {
  const options = [
    { topic: "chat_memory", action: null }, { topic: "image", action: "revoke" }, { topic: "voice", action: null },
    { topic: "ad", action: null }, { topic: "night", action: null },
  ];
  assert.deepEqual(coveredByTerms(options).map((o) => o.topic), ["chat_memory", "voice"]);
  // Android는 서버가 이미 허용으로 내려준다.
  assert.deepEqual(coveredByTerms(options.map((o) => ({ ...o, action: "allow" }))), []);
});
