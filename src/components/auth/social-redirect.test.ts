import assert from "node:assert/strict";
import { test } from "node:test";
import { type SocialProvider } from "@/lib/social-auth-shared";
import { prepareSocialRedirect, watchSocialRedirect } from "./social-redirect";

const origin = "https://auth.example.test";

function authorization(provider: SocialProvider) {
  const url = new URL({
    kakao: "https://kauth.kakao.com/oauth/authorize",
    google: "https://accounts.google.com/o/oauth2/v2/auth",
    apple: "https://appleid.apple.com/auth/authorize",
  }[provider]);
  url.search = new URLSearchParams({
    response_type: provider === "apple" ? "code id_token" : "code",
    client_id: "fixture", state: "fixture", redirect_uri: origin + "/api/auth/callback/" + provider,
  }).toString();
  return url;
}

test("인앱에서 웹 로그인을 선택하면 SDK가 있어도 웹 인가를 쓰고 일반 모바일에서는 카카오톡을 호출한다", async (t) => {
  const calls: string[] = [];
  const href = authorization("kakao").href;
  const previous = process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY;
  process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY = "fixture";
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY;
    else process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY = previous;
    Reflect.deleteProperty(globalThis, "window");
  });
  Object.assign(globalThis, { window: {
    location: { origin, assign(value: string) { assert.equal(value, href); calls.push("web"); } },
    Kakao: { isInitialized: () => true, Auth: {
      getAppKey: () => "fixture", authorize() { calls.push("talk"); return Promise.reject(new Error()); },
    } },
  } });
  for (const ua of ["Android; wv) TikTok", "iPhone AppleWebKit Mobile Pangle", "Android; wv)", "Windows NT"]) {
    const redirect = await prepareSocialRedirect("kakao", href, ua);
    assert.equal(redirect.kind, "web");
    await redirect.open();
  }
  assert.deepEqual(calls, ["web", "web", "web", "web"]);
  for (const ua of ["Android Chrome/141 Mobile Safari/537", "iPhone AppleWebKit Mobile Safari/605"]) {
    const talk = await prepareSocialRedirect("kakao", href, ua);
    assert.equal(talk.kind, "talk");
    await assert.rejects(async () => talk.open());
    assert.equal(calls.at(-1), "talk");
    await (await prepareSocialRedirect("kakao", href, ua, true)).open();
    assert.equal(calls.at(-1), "web");
  }
  assert.equal(calls.length, 8);
  // SDK 초기화 단계 예외는 아직 인가 요청을 보내지 않았으므로 같은 URL로 웹 인가를 진행한다.
  window.Kakao!.isInitialized = () => { throw new Error(); };
  await (await prepareSocialRedirect("kakao", href, "Android Chrome/141")).open();
  assert.equal(calls.at(-1), "web");
});

test("인가 주소는 제공자와 같은 사이트 콜백을 검증하고 중복 매개변수와 카카오 추가 동의를 거절한다", async (t) => {
  const calls: string[] = [];
  Object.assign(globalThis, { window: { location: { origin, assign: (value: string) => calls.push(value) } } });
  t.after(() => { Reflect.deleteProperty(globalThis, "window"); });
  for (const provider of ["google", "apple", "kakao"] as const) {
    const valid = authorization(provider);
    await (await prepareSocialRedirect(provider, valid.href, "")).open();
    assert.equal(calls.at(-1), valid.href);
    for (const href of [
      valid.href.replace("https://", "http://"), valid.href.replace("https://", "https://user@"),
      valid.href.replace(valid.host, "untrusted.example"), valid.href + "#fragment",
      valid.href + "&state=again", valid.href + "&redirect_uri=other", valid.href.replace("auth.example", "wrong.example"),
      valid.href.replace("state=fixture", "state="), valid.href.replace(valid.pathname, "/unexpected"),
    ]) await assert.rejects(prepareSocialRedirect(provider, href, ""));
  }
  await assert.rejects(prepareSocialRedirect("kakao", authorization("kakao").href + "&scope=profile_nickname", ""));
  assert.equal(calls.length, 3);
});

test("이동이 무시되면 제한 시간에 풀리고, 앱에서 돌아오거나 뒤로 가면 실패로 세지 않는다", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  Object.assign(globalThis, { window: page, document: doc });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
  const events: string[] = [];
  const watch = () => watchSocialRedirect(reason => events.push(reason));
  const dispose = watch();
  t.mock.timers.tick(11_999);
  assert.equal(events.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(events, ["timeout"]);
  dispose();
  const stop = watch();
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(60_000);
  assert.equal(events.length, 1);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(2500);
  stop();
  assert.deepEqual(events, ["timeout", "return"]);
  const restore = watch();
  page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  restore();
  const cancel = watch();
  cancel();
  t.mock.timers.tick(60_000);
  assert.deepEqual(events, ["timeout", "return", "return"]);
});

test("카카오톡은 보이는 화면에서만 5초 대기하고 웹 재시도 뒤 늦은 타이머를 무시한다", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const doc = Object.assign(new EventTarget(), { hidden: false });
  Object.assign(globalThis, { window: page, document: doc });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
  const events: string[] = [];
  const start = () => watchSocialRedirect(event => events.push(event), "talk");
  const first = start();
  t.mock.timers.tick(4999);
  assert.deepEqual(events, []);
  t.mock.timers.tick(1);
  first();
  assert.deepEqual(events, ["timeout"]);
  const next = start();
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(30_000);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(1999);
  assert.deepEqual(events, ["timeout"]);
  t.mock.timers.tick(1);
  next();
  const cancel = start();
  cancel();
  t.mock.timers.tick(12_000);
  assert.deepEqual(events, ["timeout", "return"]);
});
