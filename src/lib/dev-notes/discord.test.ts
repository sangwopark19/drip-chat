import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { devNotes, type DevNoteItem } from "@/db/schema";
import { saveDevNote } from "./data";
import { announceDevNote, devNotePost, escapeDiscord } from "./discord";
import { devNoteSchema, type DevNoteInput } from "./shared";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.DISCORD_DEV_NOTES_WEBHOOK_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const WEBHOOK = "https://discord.com/api/webhooks/1/token";
const SITE = "https://areun.ai";

const note = (patch: Partial<DevNoteInput> = {}) =>
  devNoteSchema.parse({
    title: "다인캐 제작이 편해졌어요",
    summary: "여러 인물이 나오는 작품을 만들기 쉬워졌어요.",
    items: [
      { kind: "fix", text: "미리보기에 단축어 이름이 보여요", requested: false },
      { kind: "new", text: "등장인물 카드를 10명까지 만들어요", requested: true },
      { kind: "improve", text: "말풍선이 지문과 대사로 나뉘어요", requested: true },
    ],
    published: true,
    publishedAt: null,
    threadIds: [],
    ...patch,
  });

/** 보낸 요청을 모아 두는 가짜 fetch */
function recorder(status = 200) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const send = (async (url: URL | string, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ id: "1", channel_id: "2" }), { status });
  }) as typeof fetch;
  return { calls, send };
}

const postedAt = async (id: string) => (await db.select({ at: devNotes.discordPostedAt }).from(devNotes).where(eq(devNotes.id, id)))[0].at;

test("포럼 글: 날짜·제목, 새 기능→개선→고침 순서, 의견 반영 수, 노트 목록 링크", () => {
  const post = devNotePost({ ...note(), publishedAt: new Date("2026-12-06T15:30:00Z") }, SITE);
  // 한국 시간으로 날짜를 적는다(UTC 12/6 15:30 = KST 12/7 00:30)
  assert.equal(post.thread_name, "12/7 개발자 노트 — 다인캐 제작이 편해졌어요");
  assert.equal(
    post.content,
    [
      "여러 인물이 나오는 작품을 만들기 쉬워졌어요. (의견 2건 반영)",
      "**새 기능**\n- 등장인물 카드를 10명까지 만들어요",
      "**개선**\n- 말풍선이 지문과 대사로 나뉘어요",
      "**고침**\n- 미리보기에 단축어 이름이 보여요",
      "의견 보내 주신 분들 고마워요. 궁금한 점은 이 글에 댓글로 남겨 주세요.\n지난 노트 전체: https://areun.ai/dev-notes",
    ].join("\n\n"),
  );
  assert.deepEqual(post.allowed_mentions, { parse: [] });
});

test("의견 반영이 없고 요약이 비면 첫 줄과 감사 인사를 빼고, 노트 글의 디스코드 서식 문자는 그대로 보이게 한다", () => {
  const post = devNotePost({ title: "고침", summary: "", items: [{ kind: "fix", text: "*별표*와 _밑줄_, ||가림||, `코드`", requested: false }], publishedAt: new Date() }, SITE);
  assert.ok(post.content.startsWith("**고침**\n- \\*별표\\*와 \\_밑줄\\_, \\|\\|가림\\|\\|, \\`코드\\`"));
  assert.ok(post.content.includes("\n\n궁금한 점은 이 글에 댓글로 남겨 주세요."));
  assert.ok(!post.content.includes("고마워요"));
  assert.equal(escapeDiscord("# 제목\n> 인용"), "\\# 제목\n\\> 인용");
});

test("본문이 2,000자를 넘으면 뒤쪽 줄부터 빼고 남은 줄 수를 적는다", () => {
  const items: DevNoteItem[] = Array.from({ length: 20 }, (_, i) => ({ kind: i < 10 ? "new" : "fix", text: `${i + 1}번째 변경 `.padEnd(200, "가"), requested: false }));
  const post = devNotePost({ title: "가".repeat(60), summary: "나".repeat(200), items, publishedAt: new Date() }, SITE);
  assert.ok(post.content.length <= 2000);
  assert.ok(post.thread_name.length <= 100);
  const shown = post.content.split("\n").filter((l) => l.startsWith("- ")).length;
  assert.ok(shown > 0 && shown < 20);
  assert.ok(post.content.includes(`그 밖의 변경 ${20 - shown}줄은 아른 개발자 노트에서 볼 수 있어요.`));
  assert.ok(post.content.endsWith("지난 노트 전체: https://areun.ai/dev-notes"));
  // 앞쪽(새 기능)부터 남긴다
  assert.ok(post.content.includes("- 1번째 변경"));
});

test("처음 공개될 때 한 번만 올리고, 비공개 저장·다시 저장은 올리지 않는다", async () => {
  const { calls, send } = recorder();
  const draft = await saveDevNote(note({ published: false }));
  assert.equal(await announceDevNote(draft.id, { webhookUrl: WEBHOOK, siteUrl: SITE, send }), "skipped");
  assert.equal(calls.length, 0);

  await saveDevNote(note({ id: draft.id, published: true }));
  assert.equal(await announceDevNote(draft.id, { webhookUrl: WEBHOOK, siteUrl: SITE, send }), "posted");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${WEBHOOK}?wait=true`);
  assert.match(String(calls[0].body.thread_name), /개발자 노트 — 다인캐 제작이 편해졌어요$/);
  assert.ok(await postedAt(draft.id));

  // 공개 뒤 고쳐 저장해도 다시 올리지 않는다
  await saveDevNote(note({ id: draft.id, title: "고친 제목" }));
  assert.equal(await announceDevNote(draft.id, { webhookUrl: WEBHOOK, siteUrl: SITE, send }), "skipped");
  assert.equal(calls.length, 1);
});

test("같은 노트를 동시에 저장해도 디스코드에는 한 번만 올라간다", async () => {
  const { calls, send } = recorder();
  const { id } = await saveDevNote(note());
  const results = await Promise.all([1, 2, 3].map(() => announceDevNote(id, { webhookUrl: WEBHOOK, siteUrl: SITE, send })));
  assert.deepEqual(results.sort(), ["posted", "skipped", "skipped"]);
  assert.equal(calls.length, 1);
});

test("디스코드가 받지 않으면 표시를 되돌려 다음 저장 때 다시 올린다", async () => {
  const { id } = await saveDevNote(note());
  const down = recorder(500);
  assert.equal(await announceDevNote(id, { webhookUrl: WEBHOOK, siteUrl: SITE, send: down.send }), "failed");
  assert.equal(await postedAt(id), null);

  const offline = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  assert.equal(await announceDevNote(id, { webhookUrl: WEBHOOK, siteUrl: SITE, send: offline }), "failed");
  assert.equal(await postedAt(id), null);

  const up = recorder();
  assert.equal(await announceDevNote(id, { webhookUrl: WEBHOOK, siteUrl: SITE, send: up.send }), "posted");
  assert.equal(up.calls.length, 1);
});

test("웹후크 주소가 없으면 올리지 않고 표시도 하지 않아, 주소를 넣은 뒤 저장하면 올라간다", async () => {
  const { id } = await saveDevNote(note());
  assert.equal(await announceDevNote(id, { webhookUrl: "" }), "unconfigured");
  assert.equal(await postedAt(id), null);
  const draft = await saveDevNote(note({ published: false }));
  assert.equal(await announceDevNote(draft.id, { webhookUrl: "" }), "skipped");

  const { calls, send } = recorder();
  assert.equal(await announceDevNote(id, { webhookUrl: WEBHOOK, siteUrl: SITE, send }), "posted");
  assert.equal(calls.length, 1);
});

test("실제 fetch로 웹후크에 JSON을 보내고 wait=true로 응답을 기다린다", async () => {
  const { createServer } = await import("node:http");
  const got: { url?: string; type?: string; body?: Record<string, unknown> } = {};
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      Object.assign(got, { url: req.url, type: req.headers["content-type"], body: JSON.parse(raw) });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "1", channel_id: "2" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as { port: number };
    const { id } = await saveDevNote(note());
    assert.equal(await announceDevNote(id, { webhookUrl: `http://127.0.0.1:${port}/api/webhooks/1/token`, siteUrl: SITE }), "posted");
    assert.equal(got.url, "/api/webhooks/1/token?wait=true");
    assert.equal(got.type, "application/json");
    assert.deepEqual(got.body?.allowed_mentions, { parse: [] });
    assert.ok(String(got.body?.content).includes("**새 기능**"));
  } finally {
    server.close();
  }
});
