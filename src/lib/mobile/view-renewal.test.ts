import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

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

class Element {
  children: Element[] = [];
  textContent = "";
  value = "";
  hidden = false;
  attributes: Record<string, string> = {};
  onsubmit?: (event: { preventDefault(): void }) => Promise<void>;
  onclick?: () => Promise<void>;
  constructor(readonly tag: string) {}
  append(...nodes: Element[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: Element[]) { this.children = nodes; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  before() {}
  all(): Element[] { return this.children.flatMap((child) => [child, ...child.all()]); }
}
type Answer = (path: string, body: Record<string, unknown>) => { data?: unknown; code?: string };

// 대화방을 연다. answer는 /views/redeem을 뺀 요청에 답한다.
async function openRoom(answer: Answer) {
  const handlers = new Map<string, EventHandler>();
  const listen = (name: string, fn: EventHandler) => handlers.set(name, fn);
  const window = { top: {} as unknown, addEventListener: listen, ReactNativeWebView: { postMessage() {} } };
  window.top = window;
  const root = new Element("main"), notice = new Element("div");
  const timers = new Map<number, () => void>();
  const document = {
    querySelector: () => root, querySelectorAll: () => [], getElementById: () => notice,
    addEventListener: listen, createElement: (name: string) => new Element(name),
    documentElement: { scrollHeight: 100 }, body: { scrollHeight: 100 },
  };
  runInNewContext(script, {
    window, document, crypto, AbortController, addEventListener: listen, innerHeight: 600, scrollY: 0, scrollTo() {},
    setInterval() {}, setTimeout(fn: () => void, ms: number) { timers.set(ms, fn); }, clearTimeout() {},
    async fetch(path: string, options: { body?: string }) {
      const { data, code } = path.endsWith("/redeem")
        ? { data: { screen: "room", params: { roomId: "room" }, csrf: "test", epoch: 7, expiresAt: new Date(Date.now() + 600000).toISOString() } }
        : answer(path.replace("/api/mobile/v1", ""), JSON.parse(options.body ?? "{}"));
      return { ok: !code, json: async () => ({ v: 1, ...(code ? { error: { code } } : { data }) }) };
    },
  });
  for (const type of ["HELLO", "INIT"]) await handlers.get("message")!({
    data: JSON.stringify({ type, nonce: "random-session-nonce", epoch: 1, sessionEpoch: 7, guest: false, ticket: "test" }),
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await settle();
  const form = root.children.at(-1)!;
  const input = form.children.find((child) => child.tag === "textarea")!;
  return {
    root, form, input, notice, settle,
    buttons: () => form.all().filter((child) => child.tag === "button" && child.attributes["aria-pressed"]),
    async send(text: string) {
      input.value = text;
      await form.onsubmit!({ preventDefault() {} });
      await settle();
    },
    async poll(ms: number) {
      timers.get(ms)!();
      await settle();
    },
  };
}

test("전송 후 승인된 중간 답변을 입력란 앞에 표시하고 실패 시 비운다", async () => {
  let generation: unknown, clear = false;
  const { root, form, send, poll } = await openRoom((path, body) => {
    if (path === "/attendance") return { code: "unavailable" };
    if (path.endsWith("/turns")) generation = body.generationId;
    return {
      data: path.includes("/turns/")
        ? { text: "검사한 문장", status: clear ? "failed" : "streaming", clear }
        : { base: 60, title: "일반 작품", messages: [], seq: 1, activeGeneration: generation },
    };
  });
  const pending = root.children.at(-2)!;
  assert.equal(form.tag, "form");
  assert.equal(pending.tag, "p");
  assert.equal(pending.hidden, true);
  await send("안녕");
  assert.equal(pending.hidden, false);
  assert.equal(pending.textContent, "검사한 문장");
  clear = true;
  await poll(500);
  assert.equal(pending.textContent, "");
  assert.equal(pending.hidden, true);
});

const stamps = { filled: 2, total: 28, bonuses: [{ day: 3, bonus: 50 }] };
const freeModel = { name: "무료 모델", limit: 2, ready: true, own: false };

test("무료 답변은 직접 골랐을 때만 보내고, 횟수가 없으면 글을 남긴 채 새 값을 알린 뒤 다시 보낼 때 차감한다", async () => {
  let left = 1, state = "ready", generation: string | undefined;
  const turns: Record<string, unknown>[] = [];
  const view = await openRoom((path, body) => {
    if (path === "/attendance") return { data: { state, reward: 150, days: 7, stamps, next: null, free: { ...freeModel, left } } };
    if (path.endsWith("/turns")) {
      turns.push(body);
      state = "done";
      if (body.freeReply && !left) return { code: "free_reply_gone" };
      if (body.freeReply) left--;
      generation = String(body.generationId);
      return { data: {} };
    }
    if (path.includes("/turns/")) return { data: { status: "done", receipt: { net: 0, free: "used" } } };
    return { data: { base: 60, title: "일반 작품", messages: [], seq: 1 } };
  });
  const pressed = () => view.buttons().map((b) => [b.textContent, b.attributes["aria-pressed"]]);
  // 기본 모델을 말없이 바꾸지 않는다.
  assert.deepEqual(pressed(), [["기본 · 60크라운", "true"], ["무료 모델 무료 · 1회 남음", "false"]]);
  assert.ok(view.form.all().some((n) => n.textContent.includes("출석 보상 150크라운을 먼저 드려요")));

  await view.buttons()[1].onclick!();
  await view.send("첫 대화");
  assert.equal(turns[0].freeReply, true);
  assert.equal(view.input.value, "");
  const earned = () => view.form.all().some((n) => n.textContent === "오늘 출석했어요. 보상 150크라운을 받았어요.");
  assert.ok(earned());
  assert.equal(view.notice.textContent, "");
  assert.ok(generation);
  // 마지막 횟수를 쓴 뒤에도 고른 값은 그대로다. 다음 전송을 서버가 거절해야 기본 답변으로 돌아간다.
  assert.deepEqual(pressed().at(-1), ["무료 모델 무료 · 0회 남음", "true"]);

  await view.send("한 번 더");
  assert.equal(turns[1].freeReply, true);
  assert.equal(view.input.value, "한 번 더");
  assert.equal(view.notice.textContent, "오늘 무료 답변을 모두 썼어요. 지금 다시 보내면 답변 1회에 60크라운이 차감돼요.");
  assert.deepEqual(pressed(), []);
  assert.equal(earned(), false);

  await view.send("한 번 더");
  assert.equal("freeReply" in turns[2], false);
  assert.equal(view.input.value, "");
});

test("앱의 기본 모델이 무료 답변 모델이면 고르지 않아도 무료로 보내고, 조회가 안 되면 기본 답변만 보낸다", async () => {
  for (const known of [true, false]) {
    let left = 1;
    const turns: Record<string, unknown>[] = [];
    const view = await openRoom((path, body) => {
      if (path === "/attendance")
        return known ? { data: { state: "done", reward: 100, days: 7, stamps: null, next: null, free: { ...freeModel, left, own: true } } } : { code: "unavailable" };
      if (path.endsWith("/turns")) {
        turns.push(body);
        left = 0;
      }
      return { data: { base: 10, title: "일반 작품", messages: [], seq: 1 } };
    });
    assert.deepEqual(view.buttons(), []);
    await view.send("안녕");
    assert.equal(turns[0].freeReply, known ? true : undefined);
    // 횟수를 다 쓰면 다음 답변에 드는 크라운을 입력칸 위에 먼저 보인다.
    assert.equal(view.form.all().some((n) => n.textContent.includes("이제 답변 1회에 10크라운")), known);
    await view.send("또 안녕");
    assert.equal("freeReply" in turns[1], false);
  }
});

test("앱 화면이 불러오는 스크립트는 모두 앱 호스트에서 열린다", () => {
  const files = [...readFileSync("src/app/m/bootstrap/route.ts", "utf8").matchAll(/src="(\/m\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(files.includes("/m/view.js") && files.includes("/m/attendance.js"));
  const config = process.env.MOBILE_CONFIG;
  process.env.MOBILE_CONFIG = "{}";
  try {
    const status = (path: string) =>
      proxy(new NextRequest("http://127.0.0.1:3817" + path, { headers: { host: "127.0.0.1:3817" } })).status;
    for (const path of files) {
      assert.ok(existsSync("public" + path), path);
      assert.equal(status(path), 200, path);
    }
    assert.equal(status("/m/other.js"), 404);
  } finally {
    if (config === undefined) delete process.env.MOBILE_CONFIG;
    else process.env.MOBILE_CONFIG = config;
  }
});
