import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import manifest from "@/app/manifest";
import { installWay, isWebApp, openInstallPrompt, startWebApp, subscribeInstall } from "./web-app";

const ANDROID = "Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1";
// 홈 화면 아이콘으로 연 iPhone 웹앱의 UA에는 Safari/가 없다
const IPHONE_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15";

const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator")!;

function open(userAgent: string, { standalone = false, display = false, touch = 0 } = {}) {
  const events: string[] = [];
  const win = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: display }),
    __dripAnalytics: { track: (name: string) => void events.push(name) },
  });
  Object.assign(win, { self: win, top: win });
  Object.defineProperty(globalThis, "window", { value: win, configurable: true });
  Object.defineProperty(globalThis, "navigator", { value: { userAgent, standalone, maxTouchPoints: touch }, configurable: true });
  startWebApp();
  return { win, events };
}

function installEvent(prompt: () => Promise<unknown>) {
  return Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
}

afterEach(async () => {
  // 모듈에 남은 설치 이벤트를 비운다
  await openInstallPrompt().catch(() => {});
  Reflect.deleteProperty(globalThis, "window");
  Object.defineProperty(globalThis, "navigator", realNavigator);
});

test("Android는 브라우저 신호를 받은 뒤에만 설치할 수 있고, 한 번 쓰면 사라진다", async () => {
  const { win, events } = open(ANDROID);
  assert.equal(installWay(), null);
  let changed = 0;
  const stop = subscribeInstall(() => changed++);
  let prompted = 0;
  const event = installEvent(async () => prompted++);
  win.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true, "브라우저가 알아서 띄우는 안내는 막는다");
  assert.equal(installWay(), "prompt");
  await openInstallPrompt();
  assert.equal(prompted, 1);
  assert.equal(installWay(), null);
  assert.equal(changed, 2);
  stop();
  win.dispatchEvent(new Event("appinstalled"));
  assert.deepEqual(events, ["webapp_installed"]);
});

test("설치 창을 여는 데 실패해도 같은 신호를 다시 쓰지 않는다", async () => {
  const { win } = open(ANDROID);
  win.dispatchEvent(installEvent(async () => { throw new Error("NotAllowedError"); }));
  await assert.rejects(openInstallPrompt());
  assert.equal(installWay(), null);
});

test("iPhone·iPad 브라우저에서는 순서를 안내하고 앱 안 브라우저와 PC에서는 권하지 않는다", () => {
  open(IPHONE);
  assert.equal(installWay(), "ios");
  open(IPHONE.replace("Version/27.0", "CriOS/158.0"));
  assert.equal(installWay(), "ios");
  open(MAC, { touch: 5 });
  assert.equal(installWay(), "ios", "iPad는 Mac으로 표시된다");
  for (const ua of [MAC, `${IPHONE_APP} KAKAOTALK 26.1`, `${IPHONE_APP} musical_ly_40.0`, `${IPHONE_APP} Instagram 400`]) {
    open(ua);
    assert.equal(installWay(), null, ua);
  }
});

test("홈 화면에서 연 아른은 설치를 다시 권하지 않고 열린 횟수만 남긴다", () => {
  for (const how of [{ standalone: true }, { display: true }]) {
    const { events } = open(how.standalone ? IPHONE_APP : ANDROID, how);
    assert.equal(isWebApp(), true);
    assert.equal(installWay(), null);
    assert.deepEqual(events, ["webapp_open"]);
  }
});

test("홈 화면에서 연 아른은 주소창 없이 홈부터 열리고 일반·원형 아이콘이 모두 있다", () => {
  const { display, start_url, scope, icons } = manifest();
  assert.deepEqual({ display, start_url, scope }, { display: "standalone", start_url: "/", scope: "/" });
  assert.deepEqual(icons?.map((icon) => [icon.sizes, icon.purpose]), [["192x192", undefined], ["512x512", undefined], ["512x512", "maskable"]]);
});
