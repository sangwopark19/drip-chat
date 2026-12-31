import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { webViewDocument } from "@/lib/mobile/document";

// 네트워크를 열지 않고 빌드된 JS와 CSS, 앱 문서, V1 브리지의 조합을 실행한다.
// 앱 바이너리를 바꾸지 않는 웹 배포도 채팅·제작의 첫 화면이 열려야 통과한다.
async function verify() {
  const browser = await chromium.launch({ channel: "chrome", env: { HOME: process.env.HOME, PATH: process.env.PATH } });
  const origin = "http://127.0.0.1:3817";
  const workId = "ace4794e-6301-4df9-a36f-0cb18dd1b9b0";
  const picture = "56e7b070-0994-4ea3-a4a5-f6f8145b7341";
  try {
    for (const screen of ["explore", "room", "studio"] as const) {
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
          if (/^\/m\/(?:shared\.css|(?:shared|view|media|studio|attendance)\.js|fonts\/hahmlet-[\w-]+\.woff2)$/.test(path) || path === "/icons/app-192.png")
            return route.fulfill({ body: await readFile("public" + path), contentType: path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".woff2") ? "font/woff2" : "image/png" });
          const reply = (data: unknown) => route.fulfill({ json: { v: 1, data } });
          if (path === "/api/mobile/v1/views/redeem")
            return reply({ screen, epoch: 1, params: screen === "room" ? { roomId: "test" } : {}, csrf: "test", expiresAt: new Date(Date.now() + 600000) });
          if (screen === "explore" && path === "/api/mobile/v1/works")
            return reply({ items: [{ workId, title: "시계 공방", version: 3,
              tags: ["시계", "겨울"], pairing: "bl", publishedAt: new Date().toISOString(),
              scenes: [{ key: "first", label: "낮의 공방", firstMessage: "어서 와요." }, { key: "night", label: "밤의 공방", preview: "종이 울렸다." }] },
              { workId: picture, title: "겨울 등대", version: 1, tags: ["겨울"], scenes: [] }] });
          if (screen === "explore" && path === "/api/mobile/v1/intents") {
            assert.deepEqual(route.request().postDataJSON(), { workId, version: 3, sceneKey: "night" });
            return reply({ intent: "intent" });
          }
          if (screen === "explore" && path === "/api/mobile/v1/rooms") {
            assert.deepEqual(route.request().postDataJSON(), { intent: "intent", mode: "resume" });
            return reply({ roomId: "test" });
          }
          if (screen === "room" && path === `/api/mobile/v1/works/${workId}`)
            return reply({workId,title:"시계 공방",description:"어느 겨울의 공방",scenes:[{key:"night",label:"밤의 공방"}]});
          if (screen === "room" && path === `/api/mobile/v1/works/${workId}/cover/${picture}`)
            return route.fulfill({ contentType: "image/webp", body: Buffer.from(
              "UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoCAAIAAUAmJaACdLoB+AH4AAPIAP7v/cP/ewWCc+/9bv/0YN/lF8sYAAA=", "base64") });
          if (screen === "room" && path === "/api/mobile/v1/rooms/test")
            return reply({ title: "시계 공방", workId, versionId: "version", base: 60, seq: 1, memory: "종소리를 기억한다.",
              opening: { title: "밤의 공방", speaker: "도윤", situation: "종이 울렸다.", firstMessage: '"열두 시예요."',
                playGuide: "시계를 찾으세요.", replySuggestions: ["고장 났나요?"] },
              commands: [{ id: "command0", name: "수리", description: "시계를 고친다." }],
              speakers: [{ name: "도윤", coverId: picture }], assets: [{ code: "clock", emotion: "시계", coverId: picture }],
              messages: [{ role: "assistant", id: "a", text: '@도윤@ "반가워요."\nimg:clock' }],
              statusWindow: { display: { title: "게임 현황", fields: [{ id: "gameLevel", label: "레벨", key: "레벨", initial: "1" }] }, values: { gameLevel: "2" } } });
          if (screen === "room" && path === "/api/mobile/v1/rooms/test/position") return reply({});
          if (screen === "room" && path === "/api/mobile/v1/reports/preview")
            return reply({ items: [{ id: "a", text: "반가워요.", role: "assistant" }], previewProof: "test" });
          if (screen === "room" && path === "/api/mobile/v1/attendance")
            return reply({ state: "ready", reward: 150, days: 7, stamps: { filled: 2, total: 28, bonuses: [{ day: 3, bonus: 50 }] },
              next: null, free: { name: "무료 모델", limit: 2, left: 2, ready: true, own: false } });
          if (screen === "studio" && path === "/api/mobile/v1/studio")
            return reply({ canCreate: true, canUpload: true, models: [{ id: "test", name: "모델", cost: 0, tier: "base", supportsReasoning: false }], categories: [{ id: "test", name: "일상" }], items: [] });
        }
        errors.push("허용하지 않은 요청 " + url.pathname);
        return route.abort();
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", e => console.error("앱 보안 정책 위반", e.violatedDirective));
        Object.assign(window, { ReactNativeWebView: { postMessage(raw: string) {
          const message = JSON.parse(raw);
          if (message.type === "READY") document.documentElement.dataset.ready = "yes";
          if (message.type === "PANEL") document.documentElement.dataset.panel = String(message.payload.open);
          if (message.type === "OPEN_ROOM") document.documentElement.dataset.room = message.payload.roomId;
        } } });
      });
      await page.goto(origin + "/m/bootstrap");
      const dispatch = (type: string, landing?: string) => page.evaluate(([type, landing]) => {
        window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({
          type, epoch: 1, sessionEpoch: 1, ticket: "test", nonce: "test-session-nonce", guest: false, landing,
        }) }));
      }, [type, landing] as const);
      // 앱은 안쪽 화면이 열렸다고 들었을 때만 기기의 뒤로 가기를 웹 화면에 넘긴다.
      const panel = (open: boolean) => page.locator(`html[data-panel=${open}]`).waitFor();
      await dispatch("HELLO");
      await page.locator("html[data-ready=yes]").waitFor();
      await dispatch("INIT", screen === "explore" ? "home" : undefined);
      if (screen === "explore") {
        await panel(false);
        await page.getByRole("button", { name: "검색", exact: true }).click();
        await panel(true);
        await dispatch("BACK");
        await page.getByRole("searchbox").waitFor({ state: "detached" });
        await panel(false);
        await page.getByRole("button", { name: "태그", exact: true }).click();
        await panel(true);
        await dispatch("BACK");
        await panel(false);
        await page.getByRole("button", { name: "시계 공방 상세 보기" }).click();
        await page.getByText("어서 와요.").waitFor();
        // 하단 탭을 누르면 상세를 닫고 그 목록을 보인다.
        await dispatch("LAND", "rank");
        await page.getByRole("heading", { name: "랭킹", exact: true }).waitFor();
        assert.equal(await page.getByRole("region", { name: "작품 상세" }).count(), 0);
        await page.getByRole("button", { name: "1위 시계 공방 상세 보기" }).waitFor();
        await page.getByRole("button", { name: "태그", exact: true }).click();
        await page.getByRole("button", { name: "#시계", exact: true }).click();
        await page.getByRole("button", { name: "#시계", pressed: true }).waitFor();
        assert.equal(await page.getByRole("button", { name: "겨울 등대 상세 보기" }).count(), 0);
        assert.ok(await page.evaluate(() => [...document.fonts].some((font) => font.family.includes("Hahmlet") && font.status === "loaded")));
        await page.getByRole("button", { name: "시계 공방 상세 보기" }).click();
        await page.getByRole("button", { name: "밤의 공방", exact: true }).click();
        await page.getByText("종이 울렸다.").waitFor();
        assert.equal(await page.getByText("어서 와요.").count(), 0);
        await page.getByRole("button", { name: "대화 시작하기" }).click();
        await page.locator("html[data-room=test]").waitFor();
      } else if (screen === "room") {
        await page.getByText("게임 현황", { exact: true }).first().waitFor();
        await page.getByText("도윤", { exact: true }).first().waitFor();
        await page.locator('img[alt="시계"][src^="blob:"]').waitFor();
        await page.locator('img[alt=""][src^="blob:"]').first().waitFor();
        await page.getByRole("button", { name: "장면 더 읽기", exact: true }).click();
        await page.getByText("시계를 찾으세요.").waitFor();
        const field = page.getByRole("textbox", { name: "메시지 입력" });
        await page.getByRole("button", { name: "고장 났나요?", exact: true }).click();
        assert.equal(await field.inputValue(), "고장 났나요?");
        await page.getByRole("button", {name:"캐릭터로 돌아가기"}).click();
        await page.getByText("어느 겨울의 공방").first().waitFor();
        await page.getByRole("button",{name:"대화로 돌아가기"}).click();
        await page.getByRole("button",{name:"대화방 메뉴"}).click();
        await page.getByRole("button",{name:"메모리북",exact:true}).click();
        await page.getByRole("dialog").getByText("종소리를 기억한다.").waitFor();
        await page.getByRole("dialog").getByRole("button",{name:"닫기",exact:true}).last().click();
        await page.getByRole("button",{name:"크게",exact:true}).click();
        await page.getByRole("button",{name:"닫기",exact:true}).click();
        assert.equal(await field.inputValue(), "고장 났나요?");
        // 기기의 뒤로 가기는 겹쳐 연 창 가운데 맨 위부터 닫는다.
        const reasons = page.locator('dialog[aria-label="답변 신고"]'), review = page.locator('dialog[aria-label="보낼 내용 확인"]');
        await page.getByRole("button", { name: "답변 신고" }).first().click();
        await reasons.getByText("스팸·광고").click();
        await reasons.getByRole("button", { name: "다음" }).click();
        await review.waitFor();
        await dispatch("BACK");
        await review.waitFor({ state: "detached" });
        assert.equal(await reasons.count(), 1);
        await dispatch("BACK");
        await reasons.waitFor({ state: "detached" });
        await page.getByRole("button", { name: "단축어 열기" }).click();
        await page.getByRole("option", { name: /시계를 고친다/ }).click();
        assert.equal((await field.inputValue()).trimEnd(), "/수리 고장 났나요?");
        await page.getByRole("button", { name: "보내기", exact: true }).waitFor();
        await page.getByText("출석 보상 150크라운을 먼저 드려요", { exact: false }).waitFor();
        await page.getByRole("button", { name: "무료 모델 무료 · 2회 남음", pressed: false }).click();
        await page.getByRole("button", { name: "무료 모델 무료 · 2회 남음", pressed: true }).waitFor();
        await page.getByText("무료 답변", { exact: true }).waitFor();
        assert.equal((await field.inputValue()).trimEnd(), "/수리 고장 났나요?");
        await page.getByRole("button", { name: "대화방 메뉴" }).click();
        await page.getByRole("button", { name: "출석", exact: true }).click();
        assert.equal(await page.getByRole("dialog").getByRole("listitem").count(), 28);
        // 찍은 칸 둘, 오늘 찍을 셋째 칸(보너스)과 12px 이상의 보너스 글자
        const board = page.getByRole("dialog", { name: "출석" });
        const stamp = board.locator(".today");
        assert.equal(await board.locator(".done").count(), 2);
        assert.equal(await stamp.getAttribute("aria-label"), "3번째 도장 전, 보너스 50크라운");
        assert.equal(await stamp.locator("b").evaluate(el => getComputedStyle(el).fontSize), "12px");
        // 출석 창을 닫으면 메뉴가 남고, 메뉴까지 닫으면 대화로 돌아온다.
        await dispatch("BACK");
        await page.getByRole("dialog", { name: "출석" }).waitFor({ state: "detached" });
        await page.getByRole("dialog", { name: "대화방 메뉴" }).waitFor();
        await dispatch("BACK");
        await page.getByRole("dialog").waitFor({ state: "detached" });
      } else {
        // 기기의 뒤로 가기는 창, 편집 화면 순서로 닫고 쓰던 내용이 있으면 먼저 묻는다.
        await panel(false);
        await page.getByRole("button", { name: /채팅 게임 만들기/ }).click();
        await panel(true);
        await dispatch("BACK");
        await panel(false);
        await page.getByRole("button", { name: /캐릭터챗 만들기/ }).click();
        await page.locator("#character-name").fill("하늘");
        await dispatch("BACK");
        await page.getByText("저장하지 않고 나갈까요?").waitFor();
        await dispatch("BACK");
        await page.getByRole("alertdialog").waitFor({ state: "detached" });
        assert.equal(await page.locator("#character-name").inputValue(), "하늘");
        await dispatch("BACK");
        await page.getByRole("button", { name: "나가기", exact: true }).click();
        await page.getByRole("button", { name: /채팅 게임 만들기/ }).click();
        await page.getByRole("button", { name: "AI 초안" }).waitFor();
        await page.getByRole("button", { name: "예시로 시작" }).click();
        const name = await page.locator("#character-name").inputValue();
        assert.ok(name);
        // 머리 52px와 단계 48px만 위에 고정하고, 모드와 단계는 단계 줄의 목록에서 고른다.
        assert.equal(await page.locator("div.sticky.top-0").first().evaluate(el => el.getBoundingClientRect().height), 100);
        const tab = async (name: string) => {
          await page.getByRole("navigation", { name: "작성 단계" }).locator("[aria-haspopup=menu]").click();
          await page.getByRole("menuitemradio", { name }).click();
          await page.getByRole("menu").waitFor({ state: "detached" });
        };
        await tab("상세 모드");
        const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
        await page.locator("#game-goal").fill("등대를 켠다");
        await tab("프로필");
        assert.equal(await page.locator("#character-name").inputValue(), name);
        await tab("등장인물");
        await click("인물 추가");
        await page.locator('[id^="cast-name-"]').fill("온유");
        await tab("시작 상황");
        await click("설정 추가");
        await page.locator("#scenario-title").fill("새벽 공방");
        await page.locator("#scenario-situation").fill("항구에 종이 울린다.");
        await page.locator("#scenario-first-message").fill("나침반이 있나요?");
        await click("온유");
        await page.locator('[id^="scenario-speaker-"]').click();
        await page.getByRole("option", { name: "온유" }).click();
        await tab("로어북");
        await click("추가");
        await page.getByLabel("로어북 제목").fill("지도");
        await click("확인");
        await page.locator('[id^="lore-content-"]').fill("남쪽 부두에 배가 들어온다.");
        await page.locator('[id^="lore-keyword-"]').fill("나침반");
        await page.locator('[id^="lore-keyword-"]').press("Enter");
        await click("공개 미리보기");
        const modal = page.getByRole("dialog");
        await modal.getByText("나침반이 있나요?").first().waitFor();
        assert.equal(await modal.getByText("남쪽 부두에 배가 들어온다.").count(), 0);
        await click("이 장면으로 테스트하기");
        await modal.getByRole("button", { name: "추천 답변" }).waitFor();
        await click("미리보기 닫기");
        await tab("기타 설정 및 등록");
        await page.getByText("전체 이용가", { exact: false }).first().waitFor();
        assert.equal(await page.getByRole("button", { name: /19세|성인|결제/ }).count(), 0);
        // 검사에 걸리면 첫 단계의 목록으로 가고, 하나 남은 단계에서는 누른 항목의 칸으로 간다.
        await click("검토 요청");
        await page.getByRole("heading", { name: "프로필에서 1개를 확인해 주세요" }).waitFor();
        await tab("기타 설정 및 등록");
        await click("해시태그는 최소 1개 이상이어야 합니다.");
        await page.locator("#character-tags:focus").fill("등대");
        await page.getByRole("heading", { name: /확인해 주세요/ }).waitFor({ state: "detached" });
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      if (screen !== "explore") assert.equal(await page.locator(".bg-background").first().evaluate(el => getComputedStyle(el).backgroundColor), "rgb(247, 244, 246)");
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
