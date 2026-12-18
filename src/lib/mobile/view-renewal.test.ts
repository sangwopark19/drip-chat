import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

// 실제 웹뷰 스크립트를 실행하되 시간·브리지·문서와 네트워크만 시험용 구현으로 교체한다.
const script = readFileSync("public/m/view.js", "utf8");
type EventHandler = (event: { data: string }) => Promise<void> | void;
type RenderApi = (path: string, body?: unknown) => Promise<unknown>;
type View = { csrf: string; epoch: number; screen: string; expiresAt: string; params: { roomId?: string } };

function harness() {
  let now = 1_800_000_000_000;
  const handlers = new Map<string, EventHandler>();
  const timers = new Map<number, { at: number; fn: () => void }>();
  const calls: { path: string; csrf?: string }[] = [];
  const posted: string[] = [];
  const form = { value: "작성 중인 문장" };
  let api!: RenderApi;
  let content: unknown;
  let count = 0;
  const listeners = (event: string, fn: EventHandler) => handlers.set(event, fn);
  const expire = (ms: number) => new Date(now + ms).toISOString();
  const grant = (ms = 600_000): View => ({ csrf: crypto.randomUUID(), screen: "studio", epoch: 7, expiresAt: expire(ms), params: {} });
  let answer: () => Promise<unknown> = async () => grant();
  const window = {
    top: {} as unknown,
    ReactNativeWebView: { postMessage: (raw: string) => posted.push(JSON.parse(raw).type) },
    addEventListener: listeners,
    openStudio: (_root: unknown, request: RenderApi) => {
      api = request;
      content = form;
      count++;
    },
  };
  window.top = window;
  const root = { replaceChildren: (element: unknown) => { content = element; } };
  const document = {
    querySelector: () => root, querySelectorAll: () => [], getElementById: () => ({}),
    addEventListener: listeners, createElement: () => ({}),
  };
  let next = 0;
  runInNewContext(script, {
    window, document, addEventListener: listeners, crypto, AbortController,
    Date: { now: () => now, parse: Date.parse },
    setTimeout(fn: () => void, delay: number) {
      timers.set(++next, { fn, at: now + delay });
      return next;
    },
    clearTimeout(id: number) { timers.delete(id); },
    async fetch(path: string, options: { headers: Record<string,string> }) {
      calls.push({ path, csrf: options.headers["X-CSRF"] });
      const data = await answer();
      return { ok: true, json: async () => ({ v: 1, data }) };
    },
  });
  const message = (type: string, patch = {}) => handlers.get("message")!({
    data: JSON.stringify({ type, nonce: "random-session-nonce", epoch: 1, sessionEpoch: 7, guest: false, ticket: "test", ...patch }),
  });
  return {
    posted, calls, grant, message,
    answer(fn: typeof answer) { answer = fn; },
    hidden() { return content !== form; },
    count() { return count; },
    request: (path: string, body?: unknown) => api(path, body),
    leave() { handlers.get("pagehide")!({ data: "" }); },
    async start() { await message("HELLO"); await message("INIT"); },
    async tick(ms: number) {
      now += ms;
      for (const [id, event] of timers) if (event.at <= now) {
        timers.delete(id);
        event.fn();
      }
      await new Promise(resolve => setImmediate(resolve));
    },
  };
}

test("웹뷰를 10분 넘게 열어도 같은 입력 폼을 유지하고 새 CSRF로 대기 명령을 한 번만 보낸다", async () => {
  const view = harness();
  await view.start();
  await view.tick(539999);
  assert.deepEqual(view.posted, ["READY"]);
  await view.tick(1);
  assert.deepEqual(view.posted, ["READY", "RENEW_VIEW"]);
  const waiting = view.request("/write", { value: "합성 자료" });
  assert.equal(view.calls.length, 1);
  const next = view.grant();
  view.answer(async () => next);
  await view.message("RENEW", { nonce: "wrong-nonce" });
  assert.equal(view.calls.length, 1);
  await view.message("RENEW");
  await waiting;
  assert.equal(view.calls.filter(c => c.path.endsWith("/write")).length, 1);
  assert.equal(view.calls.at(-1)?.csrf, next.csrf);
  await view.tick(65_000);
  assert.equal(view.hidden(), false);
  assert.equal(view.count(), 1);
  await view.tick(475_000);
  assert.deepEqual(view.posted, ["READY", "RENEW_VIEW", "RENEW_VIEW"]);
});

test("짧은 만료 시각·응답 누락·권한 오류·다른 계정과 화면의 갱신은 보호 화면을 닫는다", async () => {
  for (const failure of ["timeout", "error", "account", "screen", "old"]) {
    const view = harness();
    const first = view.grant(10_000);
    view.answer(async () => first);
    await view.start();
    await view.tick(8000);
    assert.equal(view.posted.at(-1), "RENEW_VIEW");
    if (failure === "timeout") await view.tick(2000);
    else {
      view.answer(async () => {
        if (failure === "error") throw Error("no response");
        if (failure === "old") return first;
        return { ...view.grant(), ...(failure === "screen" ? { screen: "explore" } : { epoch: 8 }) };
      });
      await view.message("RENEW", failure === "account" ? { sessionEpoch: 8 } : {});
    }
    assert.equal(view.hidden(), true, failure);
    await assert.rejects(view.request("/after"), /expired/);
    await view.message("INIT");
    assert.equal(view.count(), 1);
  }
});

test("잠금·문서 종료 뒤에는 이미 요청한 응답과 대기 중인 작업을 전달하지 않는다", async () => {
  for (const exit of ["PAUSE", "pagehide"]) {
    const view = harness();
    await view.start();
    let finish!: (data: string) => void;
    view.answer(() => new Promise(done => { finish = done; }));
    const prior = view.request("/read");
    await view.tick(540_000);
    assert.deepEqual(view.posted, ["READY"]);
    const queued = view.request("/write", {});
    const failed = Promise.all([assert.rejects(prior, /expired/), assert.rejects(queued, /expired/)]);
    if (exit === "PAUSE") await view.message("PAUSE");
    else view.leave();
    finish("지연된 자료");
    await failed;
    assert.equal(view.hidden(), true);
    assert.deepEqual(view.posted, ["READY"]);
    assert.equal(view.calls.length, 2);
  }
});

test("전송 후 승인된 중간 답변을 입력란 앞에 표시하고 실패 시 비운다", async () => {
  const handlers = new Map<string, EventHandler>();
  const listen = (name: string, fn: EventHandler) => handlers.set(name, fn);
  const window = { top: {} as unknown, addEventListener: listen, ReactNativeWebView: { postMessage() {} } };
  window.top = window;
  class Element {
    children: Element[] = [];
    textContent = "";
    value = "";
    hidden = false;
    onsubmit?: (event: { preventDefault(): void }) => Promise<void>;
    constructor(readonly tag: string) {}
    append(...nodes: Element[]) { this.children.push(...nodes); }
    replaceChildren(...nodes: Element[]) { this.children = nodes; }
    setAttribute() {}
    before() {}
  }
  const root = new Element("main");
  let generation: string | undefined, clear = false, poll: (() => void) | undefined;
  const document = {
    querySelector: () => root, querySelectorAll: () => [], getElementById: () => ({}),
    addEventListener: listen, createElement: (name: string) => new Element(name),
    documentElement: { scrollHeight: 100 }, body: { scrollHeight: 100 },
  };
  runInNewContext(script, {
    window, document, crypto, AbortController, addEventListener: listen, innerHeight: 600, scrollY: 0, scrollTo() {},
    setInterval() {}, setTimeout(fn: () => void, ms: number) { if (ms === 500) poll = fn; }, clearTimeout() {},
    async fetch(path: string, options: { body: string }) {
      if (path.endsWith("/turns")) generation = JSON.parse(options.body).generationId;
      const data = path.endsWith("/redeem")
        ? { screen: "room", params: { roomId: "room" }, csrf: "test", epoch: 7, expiresAt: new Date(Date.now() + 600000).toISOString() }
        : path.includes("/turns/")
          ? { text: "검사한 문장", status: clear ? "failed" : "streaming", clear }
          : { base: 60, title: "일반 작품", messages: [], seq: 1, activeGeneration: generation };
      return { ok: true, json: async () => ({ v: 1, data }) };
    },
  });
  for (const type of ["HELLO", "INIT"]) await handlers.get("message")!({
    data: JSON.stringify({ type, nonce: "random-session-nonce", epoch: 1, sessionEpoch: 7, guest: false, ticket: "test" }),
  });
  const form = root.children.at(-1)!;
  const pending = root.children.at(-2)!;
  assert.equal(form.tag, "form");
  assert.equal(pending.tag, "p");
  assert.equal(pending.hidden, true);
  form.children[0].value = "안녕";
  await form.onsubmit!({ preventDefault() {} });
  assert.equal(pending.hidden, false);
  assert.equal(pending.textContent, "검사한 문장");
  clear = true;
  poll!();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pending.textContent, "");
  assert.equal(pending.hidden, true);
});
