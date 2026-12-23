import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { webViewDocument } from "@/lib/mobile/document";

// 네트워크를 열지 않고 빌드된 JS와 CSS, 앱 문서, V1 브리지의 조합을 실행한다.
// 앱 바이너리를 바꾸지 않는 웹 배포도 채팅·제작의 첫 화면이 열려야 통과한다.
async function verify() {
  const browser = await chromium.launch({ channel: "chrome", env: { HOME: process.env.HOME, PATH: process.env.PATH } });
  const origin = "http://127.0.0.1:3817";
  try {
    for (const screen of ["room", "studio"] as const) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true });
      page.setDefaultTimeout(6000);
      const errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin === origin && !url.search) {
          const path = url.pathname;
          if (path === "/m/bootstrap") {
            const html = webViewDocument("1");
            return route.fulfill({ body: await html.text(), headers: Object.fromEntries(html.headers) });
          }
          if (/^\/m\/(?:shared\.css|(?:shared|view|media|community|studio|attendance)\.js)$/.test(path) || path === "/icons/app-192.png")
            return route.fulfill({ body: await readFile("public" + path), contentType: path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "image/png" });
          const reply = (data: unknown) => route.fulfill({ json: { v: 1, data } });
          if (path === "/api/mobile/v1/views/redeem")
            return reply({ screen, epoch: 1, params: screen === "room" ? { roomId: "test" } : {}, csrf: "test", expiresAt: new Date(Date.now() + 600000) });
          if (screen === "room" && path === "/api/mobile/v1/rooms/test")
            return reply({ title: "시계 공방", base: 60, seq: 1, messages: [{ role: "assistant", id: "a", text: "반가워요." }],
              statusWindow: { display: { title: "게임 현황", fields: [{ id: "gameLevel", label: "레벨", key: "레벨", initial: "1" }] }, values: { gameLevel: "2" } } });
          if (screen === "room" && path === "/api/mobile/v1/rooms/test/position") return reply({});
          if (screen === "room" && path === "/api/mobile/v1/attendance")
            return reply({ state: "ready", reward: 150, days: 7, stamps: { filled: 2, total: 28, bonuses: [{ day: 3, bonus: 50 }] },
              next: null, free: { name: "무료 모델", limit: 2, left: 2, ready: true, own: false } });
          if (screen === "studio" && path === "/api/mobile/v1/studio")
            return reply({ canCreate: true, canUpload: true, models: [{ id: "test", name: "모델" }], categories: [{ id: "test", name: "일상" }], items: [] });
        }
        errors.push("허용하지 않은 요청 " + url.pathname);
        return route.abort();
      });
      await page.addInitScript(() => {
        Object.assign(window, { ReactNativeWebView: { postMessage(raw: string) {
          if (JSON.parse(raw).type === "READY") document.documentElement.dataset.ready = "yes";
        } } });
      });
      await page.goto(origin + "/m/bootstrap");
      const dispatch = (type: string) => page.evaluate(type => {
        window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({
          type, epoch: 1, sessionEpoch: 1, ticket: "test", nonce: "test-session-nonce", guest: false,
        }) }));
      }, type);
      await dispatch("HELLO");
      await page.locator("html[data-ready=yes]").waitFor();
      await dispatch("INIT");
      if (screen === "room") {
        await page.getByText("게임 현황", { exact: true }).first().waitFor();
        await page.getByRole("textbox", { name: "메시지 입력" }).fill("테스트");
        await page.getByRole("button", { name: "보내기", exact: true }).waitFor();
        await page.getByText("출석 보상 150크라운을 먼저 드려요", { exact: false }).waitFor();
        await page.getByRole("button", { name: "무료 모델 무료 · 2회 남음", pressed: false }).click();
        await page.getByRole("button", { name: "무료 모델 무료 · 2회 남음", pressed: true }).waitFor();
        await page.getByText("무료 답변", { exact: true }).waitFor();
        assert.equal(await page.getByRole("textbox", { name: "메시지 입력" }).inputValue(), "테스트");
        await page.getByRole("button", { name: "출석", exact: true }).click();
        assert.equal(await page.getByRole("dialog").getByRole("listitem").count(), 28);
        await page.getByRole("button", { name: "닫기", exact: true }).click();
        assert.equal(await page.getByRole("dialog").count(), 0);
      } else {
        await page.getByRole("button", { name: /채팅 게임 만들기/ }).click();
        await page.getByRole("button", { name: "예시로 시작" }).click();
        const name = await page.locator("#character-name").inputValue();
        assert.ok(name);
        await page.getByRole("button", { name: "상세 모드" }).click();
        assert.equal(await page.locator("#character-name").inputValue(), name);
        await page.locator("#game-goal").fill("등대를 켠다");
        await page.getByText("전체 이용가", { exact: false }).first().waitFor();
        assert.equal(await page.getByRole("button", { name: /19세|성인|결제|AI 초안/ }).count(), 0);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.equal(await page.locator(".bg-background").first().evaluate(el => getComputedStyle(el).backgroundColor), "rgb(255, 252, 250)");
      await dispatch("PAUSE");
      await page.getByText("화면을 다시 열어 주세요.").waitFor();
      assert.equal(await page.locator("textarea, [role=dialog]").count(), 0);
      assert.deepEqual(errors, []);
      await page.close();
      console.log("[webview]", screen, "390px · 공통 화면, 요청 경계, 잠금 확인");
    }
  } finally { await browser.close(); }
}

void verify().catch(error => { console.error(error); process.exitCode = 1; });
