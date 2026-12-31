import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { NextRequest } from "next/server";
import { webViewDocument } from "@/lib/mobile/document";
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
  const shades: unknown[] = [];
  let dialog: { classList: { contains: () => boolean } } | null = null, mutated = () => {};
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
    ReactNativeWebView: { postMessage: (raw: string) => {
      const { type, payload } = JSON.parse(raw);
      if (type === "SHADE") shades.push(payload);
      posted.push(type);
    } },
    addEventListener: listeners,
    openStudio: (_root: unknown, request: RenderApi) => {
      api = request;
      content = form;
      count++;
    },
  };
  window.top = window;
  const root = { replaceChildren: (element: unknown) => { content = element; }, removeAttribute() {}, getAttribute: () => null };
  // 앱 문서의 <html>. 테마를 고를 수 있는 앱에만 data-shell이 붙는다.
  const classes = new Set<string>();
  const page = {
    dataset: {} as Record<string, string>,
    classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } },
  };
  const document = {
    documentElement: page,
    body: {}, querySelector: (query: string) => (query === "dialog[open]" ? dialog : query.startsWith(":is(") ? null : root), querySelectorAll: () => [], getElementById: () => ({}),
    addEventListener: listeners, createElement: () => ({ append() {} }),
  };
  let next = 0;
  runInNewContext(script, {
    window, document, navigator: { userAgent: "iPhone" }, addEventListener: listeners, crypto, AbortController,
    MutationObserver: class { constructor(fn: () => void) { mutated = fn; } observe() {} },
    Date: { now: () => now, parse: Date.parse },
    setTimeout(fn: () => void, delay: number) {
      timers.set(++next, { fn, at: now + delay });
      return next;
    },
    clearTimeout(id: number) { timers.delete(id); },
    requestAnimationFrame(fn: () => void) { fn(); },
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
    posted, shades, calls, grant, message,
    /** 창을 열거나(가운데·아래) 닫은 뒤 화면이 바뀐 것을 알린다. */
    open(style: "sheet" | "" | null) {
      dialog = style === null ? null : { classList: { contains: () => style === "sheet" } };
      mutated();
    },
    answer(fn: typeof answer) { answer = fn; },
    shell() { page.dataset.shell = "2"; },
    themes: () => [...classes],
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
  assert.deepEqual(view.posted, ["READY", "PAINTED"]);
  await view.tick(1);
  assert.deepEqual(view.posted, ["READY", "PAINTED", "RENEW_VIEW"]);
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
  assert.deepEqual(view.posted, ["READY", "PAINTED", "RENEW_VIEW", "RENEW_VIEW"]);
});

test("창이 열리면 웹 화면 밖도 어둡게 하도록 한 번만 알리고, 아래 창은 홈 막대 자리를 덮지 않는다", async () => {
  const view = harness();
  view.open("sheet");
  assert.deepEqual(view.shades, []);
  view.open(null);
  await view.start();
  view.open("sheet");
  view.open("sheet");
  view.open(null);
  view.open("");
  view.open(null);
  assert.equal(JSON.stringify(view.shades), JSON.stringify([
    { top: true, bottom: false }, { top: false, bottom: false }, { top: true, bottom: true }, { top: false, bottom: false },
  ]));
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
    assert.deepEqual(view.posted, ["READY", "PAINTED"]);
    const queued = view.request("/write", {});
    const failed = Promise.all([assert.rejects(prior, /expired/), assert.rejects(queued, /expired/)]);
    if (exit === "PAUSE") await view.message("PAUSE");
    else view.leave();
    finish("지연된 자료");
    await failed;
    assert.equal(view.hidden(), true);
    assert.deepEqual(view.posted, ["READY", "PAINTED"]);
    assert.equal(view.calls.length, 2);
  }
});

test("다른 화면이 열린 동안 잠든 웹뷰는 이용권을 되찾지 않고, 깨어나면 끊긴 조회만 새 이용권으로 다시 읽는다", async () => {
  const view = harness();
  await view.start();
  // 요청하는 사이 대화방이 이용권을 가져갔다.
  view.answer(async () => { throw Error("expired"); });
  const cut = view.request("/read");
  await view.message("SLEEP");
  const waiting = view.request("/later");
  await view.tick(560_000);
  assert.deepEqual(view.posted, ["READY", "PAINTED"]);
  assert.equal(view.calls.length, 2);
  assert.equal(view.hidden(), false);
  const next = view.grant();
  view.answer(async () => next);
  await view.message("RENEW");
  await Promise.all([cut, waiting]);
  assert.deepEqual(view.calls.slice(3).map(({ path, csrf }) => [path.split("/").at(-1), csrf]).sort(), [["later", next.csrf], ["read", next.csrf]]);
  assert.equal(view.count(), 1);

  // 명령은 결과를 모르므로 다시 보내지 않는다.
  view.answer(async () => { throw Error("expired"); });
  const command = view.request("/write", { value: "합성 자료" });
  await view.message("SLEEP");
  await assert.rejects(command, /expired/);
});

type Answer = (path: string, body: Record<string, unknown>) => { data?: unknown; code?: string };
type Actions = {
  submit: (text: string) => Promise<boolean>;
  stop: () => Promise<boolean>;
  media: (id: string) => void;
  confirm: (kind: "regenerate" | "continue", target?: string) => void;
  attendance: () => void;
  chooseFree: (value: boolean) => void;
};
type Rendered = {
  data: { base: number; statusWindow?: { values: { gameLevel: string } } };
  pending: string;
  receipt: string;
  perks: { state: string; free: { left: number } | null } | null;
  earned: number;
  free: boolean;
  sent: { text: string } | null;
  replacing: string | null;
};
type Element = { textContent: string; children: Element[]; onclick?: () => Promise<void> };

// 대화방을 연다. answer는 /views/redeem을 뺀 요청에 답하고, 공통 화면은 받은 값만 기록한다.
async function openRoom(answer: Answer, userAgent = "iPhone") {
  const handlers = new Map<string, EventHandler>();
  const listen = (name: string, fn: EventHandler) => handlers.set(name, fn);
  const timers = new Map<number, () => void>();
  const opened: { media?: string; attendance?: unknown } = {};
  const drafts: string[] = [], posted: string[] = [];
  let actions!: Actions, rendered!: Rendered, retired = false;
  const window = {
    top: {} as unknown,
    addEventListener: listen,
    ReactNativeWebView: { postMessage: (raw: string) => { posted.push(JSON.parse(raw).type); } },
    areunRoom: {
      mount(_host: unknown, callbacks: Actions) {
        actions = callbacks;
        return {
          render(state: Rendered) { rendered = state; },
          position() { return undefined; },
          unmount() { retired = true; },
        };
      },
    },
    openMedia(_dialog: unknown, _api: RenderApi, _room: string, message: { id: string }) { opened.media = message.id; },
    openAttendance(_dialog: unknown, info: unknown) { opened.attendance = info; },
  };
  window.top = window;
  const created: Element[] = [];
  const element = () => {
    const item = {
      textContent: "", children: [] as Element[], setAttribute() {}, removeAttribute() {}, replaceChildren() {}, showModal() {}, focus() {}, close() {},
      append(...nodes: Element[]) { item.children.push(...nodes); },
    };
    created.push(item);
    return item;
  };
  const root = element(), notice = element();
  const document = {
    querySelector: () => root, querySelectorAll: () => [], getElementById: () => notice,
    addEventListener: listen, createElement: element,
    documentElement: { scrollHeight: 100 }, body: { scrollHeight: 100 },
  };
  runInNewContext(script, {
    window, document, navigator: { userAgent }, crypto, AbortController, addEventListener: listen, innerHeight: 600, scrollY: 0, scrollTo() {},
    MutationObserver: class { observe() {} }, CustomEvent, dispatchEvent: (event: CustomEvent<string>) => drafts.push(event.detail),
    requestAnimationFrame() {}, setInterval() {}, clearInterval() {}, setTimeout(fn: () => void, ms: number) { timers.set(ms, fn); }, clearTimeout() {},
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
  return {
    actions, notice, opened, drafts, posted, settle,
    state: () => rendered,
    retired: () => retired,
    leave() { handlers.get("pagehide")!({ data: "" }); },
    texts: () => created.map((n) => n.textContent),
    /** 확인 창에서 마지막으로 만든 같은 이름의 버튼을 누른다. */
    async press(label: string) {
      await created.findLast((n) => n.textContent === label && n.onclick)!.onclick!();
      await settle();
    },
    async send(text: string) {
      const accepted = await actions.submit(text);
      await settle();
      return accepted;
    },
    async poll(ms: number) {
      timers.get(ms)!();
      await settle();
    },
  };
}

test("웹뷰 전송은 공통 화면에 승인된 중간 답변과 상태창만 넣고 실패·잠금 시 비운다", async () => {
  let generation: unknown, clear = false, stops = 0, sent = 0;
  const view = await openRoom((path, body) => {
    if (path === "/attendance") return { code: "unavailable" };
    if (path.endsWith("/turns")) {
      sent++;
      generation = body.generationId;
    }
    if (path.endsWith("/stop")) stops++;
    return {
      data: path.includes("/turns/")
        ? { text: "검사한 문장", status: clear ? "failed" : "streaming", clear }
        : { base: 60, title: "일반 작품", messages: [{ id: "m", role: "assistant", text: "안녕하세요" }],
            seq: 1, activeGeneration: generation, statusWindow: { values: { gameLevel: "2" } } },
    };
  });
  const { actions, state } = view;
  assert.equal(state().pending, "");
  assert.equal(state().data.statusWindow?.values.gameLevel, "2");
  // 출석을 조회하지 못해도 기본 답변은 그대로 보낸다.
  assert.equal(state().perks, null);
  assert.equal(state().free, false);
  actions.media("m");
  assert.equal(view.opened.media, "m");
  await actions.stop();
  assert.equal(stops, 0);
  assert.equal(await actions.submit("가".repeat(2001)), false);
  assert.equal(await actions.submit("안녕"), true);
  assert.equal(state().pending, "검사한 문장");
  assert.equal(await actions.submit("중복 전송"), false);
  assert.equal(sent, 1);
  assert.equal(stops, 0);
  clear = true;
  await view.poll(500);
  assert.equal(state().pending, "");
  await actions.stop();
  assert.equal(stops, 1);
  view.leave();
  assert.equal(view.retired(), true);
  assert.equal(await actions.submit("퇴장 뒤 전송"), false);
  assert.equal(sent, 1);
});

test("AI 기능이 막히면 iOS는 동의 화면으로 보내고, Android는 묻지 않고 설정에서 켜도록 알린다", async () => {
  for (const [userAgent, moves] of [["iPhone", true], ["Linux; Android 16", false]] as const) {
    const view = await openRoom((path) => path.endsWith("/turns") ? { code: "consent_required" } : path === "/attendance" ? { code: "unavailable" }
      : { data: { base: 60, title: "일반 작품", messages: [{ id: "m", role: "assistant", text: "안녕하세요" }], seq: 1 } }, userAgent);
    assert.equal(await view.send("안녕"), false);
    assert.equal(view.posted.includes("LOGIN"), moves, userAgent);
    assert.equal(view.notice.textContent === "설정에서 ‘대화와 기억’을 켜 주세요.", !moves, userAgent);
  }
});

test("보낸 글은 답변을 기다리는 동안 바로 보이고, 답변이 실패하면 입력칸으로 되돌린다", async () => {
  let generation: unknown, status = "streaming";
  const view = await openRoom((path, body) => {
    if (path === "/attendance") return { code: "unavailable" };
    if (path.endsWith("/turns")) {
      generation = body.generationId;
      return { data: {} };
    }
    if (path.includes("/turns/")) return { data: { status, text: "" } };
    return { data: { base: 60, title: "일반 작품", messages: [{ id: "m", role: "assistant", text: "안녕하세요" }], seq: 1, activeGeneration: status === "streaming" ? generation : null } };
  });
  assert.equal(await view.send("같이 걸을까?"), true);
  assert.equal(view.state().sent?.text, "같이 걸을까?");
  status = "failed";
  await view.poll(500);
  assert.equal(view.state().sent, null);
  assert.deepEqual(view.drafts, ["같이 걸을까?"]);
  assert.equal(view.notice.textContent, "답변을 제공하지 못했어요.");

  // 다시 생성하는 동안에는 이전 답변을 가린다.
  status = "streaming";
  view.actions.confirm("regenerate", "m");
  await view.press("다시 생성");
  assert.equal(view.state().replacing, "m");
  assert.equal(view.state().sent, null);
  status = "done";
  await view.poll(500);
  assert.equal(view.state().replacing, null);
  assert.equal(view.drafts.length, 1);
});

const stamps = { filled: 2, total: 28, bonuses: [{ day: 3, bonus: 50 }] };
const freeModel = { name: "무료 모델", limit: 2, ready: true, own: false };

test("무료 답변은 직접 골랐을 때만 보내고, 횟수가 없으면 글을 남긴 채 새 값을 알린 뒤 다시 보낼 때 차감한다", async () => {
  let left = 1, state = "ready";
  const turns: Record<string, unknown>[] = [];
  const view = await openRoom((path, body) => {
    if (path === "/attendance") return { data: { state, reward: 150, days: 7, stamps, next: null, free: { ...freeModel, left } } };
    if (path.endsWith("/turns")) {
      turns.push(body);
      state = "done";
      if (body.freeReply && !left) return { code: "free_reply_gone" };
      if (body.freeReply) left--;
      return { data: {} };
    }
    if (path.includes("/turns/")) return { data: { status: "done", receipt: { net: 0, free: "used" } } };
    return { data: { base: 60, title: "일반 작품", messages: [], seq: 1 } };
  });
  // 기본 모델을 말없이 바꾸지 않는다.
  assert.equal(view.state().free, false);
  assert.equal(view.state().perks?.state, "ready");
  view.actions.attendance();
  assert.equal(view.opened.attendance, view.state().perks);

  view.actions.chooseFree(true);
  assert.equal(view.state().free, true);
  assert.equal(await view.send("첫 대화"), true);
  assert.equal(turns[0].freeReply, true);
  assert.equal(view.state().earned, 150);
  assert.equal(view.state().receipt, "무료 답변으로 받았어요");
  assert.equal(view.notice.textContent, "");
  // 마지막 횟수를 쓴 뒤에도 고른 값은 그대로다. 다음 전송을 서버가 거절해야 기본 답변으로 돌아간다.
  assert.equal(view.state().perks?.free?.left, 0);
  assert.equal(view.state().free, true);

  // 거절되면 false를 돌려주므로 입력한 글이 남는다.
  assert.equal(await view.send("한 번 더"), false);
  assert.equal(turns[1].freeReply, true);
  assert.equal(view.notice.textContent, "오늘 무료 답변을 모두 썼어요. 지금 다시 보내면 답변 1회에 60크라운이 차감돼요.");
  assert.equal(view.state().free, false);
  assert.equal(view.state().earned, 0);
  assert.equal(view.state().receipt, "");

  assert.equal(await view.send("한 번 더"), true);
  assert.equal("freeReply" in turns[2], false);
});

test("이어 쓰기는 무료인지 크라운인지 확인 창에 보인 값으로만 보낸다", async () => {
  let left = 1;
  const turns: Record<string, unknown>[] = [];
  const view = await openRoom((path, body) => {
    if (path === "/attendance")
      return { data: { state: "done", reward: 100, days: 7, stamps: null, next: null, free: { ...freeModel, left, own: true } } };
    if (path.endsWith("/turns")) {
      turns.push(body);
      left = 0;
    }
    if (path.includes("/turns/")) return { data: { status: "done", receipt: { net: 0, free: "used" } } };
    return { data: { base: 60, title: "일반 작품", messages: [], seq: 1 } };
  });
  view.actions.confirm("continue");
  assert.ok(view.texts().includes("무료 모델 무료 답변 1회를 사용해요."));
  await view.press("이어 쓰기");
  assert.equal(turns[0].freeReply, true);
  view.actions.confirm("continue");
  assert.ok(view.texts().includes("AI 답변에 60크라운을 사용해요."));
  await view.press("이어 쓰기");
  assert.equal("freeReply" in turns[1], false);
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
    assert.equal(view.state().free, known);
    await view.send("안녕");
    assert.equal(turns[0].freeReply, known ? true : undefined);
    assert.equal(view.state().free, false);
    await view.send("또 안녕");
    assert.equal("freeReply" in turns[1], false);
  }
});

test("앱 문서는 앱이 알려 준 벌만 클래스로 받고, 알리지 않는 이전 빌드에는 지금처럼 밝은 벌을 준다", async () => {
  const html = (theme?: string | null) => webViewDocument("9", theme).text();
  assert.match(await html("dark"), /<html lang="ko" data-build="9" data-shell="2" class="dark"><head>/);
  assert.match(await html("light"), /<html lang="ko" data-build="9" data-shell="2" class="light"><head>/);
  for (const none of [undefined, null, "", "system", 'dark" onload="x'])
    assert.match(await html(none), /<html lang="ko" data-build="9"><head>/);
});

test("앱 문서와 창을 만드는 스크립트는 두 벌에서 모두 읽히도록 토큰 색만 쓴다", async () => {
  const css = (await webViewDocument("9", "dark").text()).match(/<style[^>]*>([\s\S]*?)<\/style>/)![1];
  // 창 덮개는 이전 앱의 네이티브 덮개(apps/mobile의 shade)와 같은 값이어야 해서 고정한다.
  assert.ok(css.includes("dialog::backdrop {background:rgb(20 14 18/.45)}"));
  const rest = css.replace(/dialog::backdrop \{[^}]*\}/, "").replace(/box-shadow:[^;}]*/g, "");
  const files = ["view", "media", "attendance"].map((name) => readFileSync(`public/m/${name}.js`, "utf8"));
  for (const text of [rest, ...files]) assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(|:\s*(?:white|black)\b/i);
});

test("앱에서 화면 테마를 바꾸면 열린 문서가 다시 열리지 않고 벌만 바뀐다", async () => {
  const view = harness();
  await view.start();
  await view.message("THEME", { theme: "dark" });
  assert.deepEqual(view.themes(), [], "테마를 모르는 이전 빌드의 문서는 바꾸지 않는다");
  view.shell();
  await view.message("THEME", { theme: "sepia" });
  await view.message("THEME", { theme: "dark", nonce: "wrong-nonce" });
  assert.deepEqual(view.themes(), []);
  await view.message("THEME", { theme: "dark" });
  assert.deepEqual(view.themes(), ["dark"]);
  await view.message("THEME", { theme: "light" });
  assert.deepEqual(view.themes(), ["light"]);
  assert.deepEqual(view.posted, ["READY", "PAINTED"]);
  assert.equal(view.count(), 1);
});

test("앱 화면이 불러오는 파일은 모두 앱 호스트에서 열린다", async () => {
  const files = [...(await webViewDocument("1").text()).matchAll(/(?:src|href)="(\/m\/[^"]+)"/g)].map((m) => m[1]);
  for (const path of ["/m/view.js", "/m/shared.js", "/m/shared.css", "/m/attendance.js"]) assert.ok(files.includes(path), path);
  const config = process.env.MOBILE_CONFIG;
  process.env.MOBILE_CONFIG = "{}";
  try {
    const status = (path: string) =>
      proxy(new NextRequest("http://127.0.0.1:3817" + path, { headers: { host: "127.0.0.1:3817" } })).status;
    for (const path of [...files, "/m/fonts/hahmlet-117-wght-normal.woff2"]) {
      // 공통 화면(shared)은 커밋하지 않고 빌드할 때 만든다.
      if (!/^\/m\/(?:shared\.|fonts\/)/.test(path)) assert.ok(existsSync("public" + path), path);
      assert.equal(status(path), 200, path);
    }
    for (const path of ["/m/other.js", "/m/fonts/other.woff2"]) assert.equal(status(path), 404);
  } finally {
    if (config === undefined) delete process.env.MOBILE_CONFIG;
    else process.env.MOBILE_CONFIG = config;
  }
});
