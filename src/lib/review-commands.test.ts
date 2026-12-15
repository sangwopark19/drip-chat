import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, user, type CharacterChatSettings } from "@/db/schema";
import { reviewCharacter, reviewText } from "@/lib/review";

/*
 * 공개 등록 심사가 제작자 단축어를 보는지 (lib/review.ts).
 * 단축어 지시는 그 답변의 특별 지시로, 설명은 독자의 "/" 목록에 들어가므로 심사 대상이다.
 * 실행: pnpm test (메모리 PGlite에 실제 마이그레이션을 적용한다)
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const COMMANDS: CharacterChatSettings = {
  commands: [
    { id: "c1", name: "챕터2", description: "2장으로 넘어가요", instruction: "2장 '폭풍 전야'로 장면을 넘긴다." },
    { id: "c2", name: "엔딩", description: "", instruction: "<<<END>>> 결말을 쓴다." },
  ],
};
const base = { name: "작품", details: {}, description: "", scenarios: [], keywordBooks: [], systemPrompt: "설정", creatorComment: "", isAdult: false };

it("첫 장면에 실제로 나오는 공개 이미지의 설명만 심사 글에 더한다", () => {
  const images = [
    { id: "a", code: "shop", url: "/files/shop.png", emotion: "비 오는 서점" },
    { id: "b", code: "b", url: "/files/hidden.png", emotion: "비밀 그림", hidden: true },
  ];
  const scenarios = [{ title: "장면", situation: "img:shop", firstMessage: "img:[b] 안녕" }];
  const text = reviewText({ ...base, images, scenarios, chatSettings: {} });
  assert.match(text, /비 오는 서점/);
  assert.doesNotMatch(text, /비밀 그림|hidden.png/);
});

it("시작 설정 3개의 긴 상황과 첫 대사를 끝까지 심사한다", () => {
  const scenarios = [1, 2, 3].map((n) => ({
    title: "시작" + n, situation: "가".repeat(1999) + n, firstMessage: "나".repeat(499) + n,
  }));
  const prompt = reviewText({ ...base, scenarios, chatSettings: {} });
  for (const s of scenarios) assert.ok(prompt.includes(s.situation + "\n" + s.firstMessage));
});

describe("심사 글에 제작자 단축어 넣기 (reviewText)", () => {
  it("단축어 이름·설명·지시를 [creator commands]에 넣고, 경계 표시 흉내는 바꾼다", () => {
    const text = reviewText({ ...base, chatSettings: COMMANDS });
    assert.ok(text.includes("[creator commands]"));
    assert.ok(text.includes("#1 /챕터2\ndescription: 2장으로 넘어가요\ninstruction: 2장 '폭풍 전야'로 장면을 넘긴다."));
    assert.ok(text.includes("#2 /엔딩\ninstruction: ‹‹‹END››› 결말을 쓴다."));
    assert.ok(!text.includes("instruction: <<<END>>>"));
  });

  it("대화에 쓰이지 않는 항목(기본 단축어 이름·빈 지시)은 빼고, 단축어가 없으면 칸을 만들지 않는다", () => {
    const text = reviewText({
      ...base,
      chatSettings: { commands: [{ id: "x", name: "시간경과", description: "", instruction: "무시" }, { id: "y", name: "빈", description: "", instruction: " " }] },
    });
    assert.ok(!text.includes("[creator commands]"));
    assert.equal(reviewText({ ...base, chatSettings: {} }), reviewText({ ...base, chatSettings: { commands: [] } }));
  });
});

describe("심사 글에 한 줄 소개 넣기 (reviewText)", () => {
  it("한 줄 소개는 목록·검색에 보이므로 [tagline]으로 넣고, 비어 있으면 칸을 만들지 않는다", () => {
    assert.ok(reviewText({ ...base, chatSettings: {}, tagline: "계약 결혼 3년 차" }).includes("[tagline]\n계약 결혼 3년 차"));
    assert.ok(!reviewText({ ...base, chatSettings: {}, tagline: " " }).includes("[tagline]"));
  });
});

describe("심사 중 채팅 설정이 바뀌면 판정을 버린다 (reviewCharacter)", () => {
  async function seed(chatSettings: CharacterChatSettings) {
    const userId = `u_${nanoid(10)}`;
    await db.insert(user).values({ id: userId, name: "제작자", email: `${userId}@test.local` });
    const [c] = await db
      .insert(characters)
      .values({ creatorId: userId, name: "작품", status: "published", visibility: "public", reviewStatus: "pending", chatSettings })
      .returning({ id: characters.id });
    return { userId, id: c.id };
  }
  const statusOf = async (id: string) => (await db.select({ s: characters.reviewStatus }).from(characters).where(eq(characters.id, id)))[0].s;

  it("공개 소개와 비공개 요약을 모두 심사하고 요약만 바뀌어도 지난 판정을 버린다", async () => {
    const { id } = await seed({});
    await db.update(characters).set({ description: "독자에게 공개", aiSummary: "공개하지 않는 설정" }).where(eq(characters.id, id));
    const result = await reviewCharacter(id, { judge: async (target) => {
      assert.match(reviewText(target), /독자에게 공개[\s\S]*\[private character summary\]\n공개하지 않는 설정/);
      await db.update(characters).set({ aiSummary: "" }).where(eq(characters.id, id));
      return { pass: true, flags: [], reason: "" };
    } });
    assert.equal(result, "pending");
    assert.equal(await statusOf(id), "pending");
  });

  it("서식 안쪽 글과 공개 그림 대체 글을 심사하고, 서식·공개 여부 변경 시 지난 판정을 쓰지 않는다", async () => {
    const { storedIntroduction } = await import("./intro-design");
    const images = [{ id: "a", code: "img", url: "/files/a.png", emotion: "공개 그림" }];
    for (const introFormat of ["html", "markdown"] as const) {
      const { id } = await seed({});
      const description = introFormat === "html" ? "<details><summary>더보기</summary>접힌 문장</details>" : "**본문** img:[img]";
      await db.update(characters).set({ ...storedIntroduction({ description, introFormat, images }), images }).where(eq(characters.id, id));
      const result = await reviewCharacter(id, { judge: async target => {
        const text = reviewText(target);
        assert.match(text, introFormat === "html" ? /접힌 문장/ : /공개 그림/);
        assert.doesNotMatch(text, /details>|img:\[img\]|\*\*본문/);
        await db.update(characters).set(introFormat === "html" ? { introDesign: null } : { images: [{ ...images[0], hidden: true }] }).where(eq(characters.id, id));
        return { pass: true, flags: [], reason: "" };
      } });
      assert.equal(result, "pending");
    }
  });

  it("그대로면 (모의 모드) 승인한다", async () => {
    const { id } = await seed(COMMANDS);
    assert.equal(await reviewCharacter(id), "approved");
    assert.equal(await statusOf(id), "approved");
  });

  it("판정 사이에 단축어 지시를 바꾸면 승인하지 않고 심사 대기로 둔다", async () => {
    const { userId, id } = await seed(COMMANDS);
    // 심사가 하루 한도를 세는 사이(판정 전)에 제작자가 단축어를 바꿔 다시 저장한 것처럼 만든다.
    const changed = { commands: [{ id: "c1", name: "챕터2", description: "2장으로 넘어가요", instruction: "바뀐 지시" }] };
    await db.execute(sql.raw(`
      create function test_change_commands() returns trigger language plpgsql as $$
      begin
        update characters set chat_settings = '${JSON.stringify(changed)}'::jsonb where id = '${id}';
        return new;
      end $$`));
    await db.execute(sql.raw(`
      create trigger test_change_commands after insert on rate_limits
        for each row when (new.key = 'feature:review:${userId}') execute function test_change_commands()`));
    try {
      assert.equal(await reviewCharacter(id), "pending");
      assert.equal(await statusOf(id), "pending");
      const [row] = await db.select({ settings: characters.chatSettings }).from(characters).where(eq(characters.id, id));
      assert.deepEqual(row.settings, changed);
    } finally {
      await db.execute(sql.raw("drop trigger test_change_commands on rate_limits"));
      await db.execute(sql.raw("drop function test_change_commands()"));
    }
  });
});

it("세 시작 설정의 추천 페르소나 이름과 마지막 글자까지 심사한다", () => {
  const scenarios = [1, 2, 3].map(n => ({
    title: "장면", situation: "비", firstMessage: "안녕",
    recommendedPersonas: [1, 2, 3].map(i => ({ name: `역할${n}-${i}`, description: "가".repeat(998) + n + i })),
  }));
  const text = reviewText({ ...base, scenarios, chatSettings: {} });
  for (const s of scenarios) for (const p of s.recommendedPersonas) assert.ok(text.includes(p.name + "\n" + p.description));
});

it("HTML 소개의 3만 자 끝에 접은 문장과 공개 이미지 설명도 전부 심사한다", async () => {
  const { storedIntroduction } = await import("./intro-design");
  const images = [{ id: "a", code: "face", url: "/files/face", emotion: "여름 밤" }];
  const tail = "<details><summary>접기</summary>마지막 문장img:[face]</details>";
  const description = "앞".repeat(30000 - tail.length) + tail;
  const intro = storedIntroduction({ description, introFormat: "html", images });
  const text = reviewText({ ...base, ...intro, images, chatSettings: {} });
  assert.match(text, /마지막 문장[\s\S]*여름 밤/);
  assert.doesNotMatch(text, /<details>|img:\[face\]/);
});

it("단축어의 공개 양식 문구는 접힌 부분까지 심사하며 제거된 스크립트나 스타일은 넣지 않는다", () => {
  const template = '<details style="color:red"><summary>필독</summary>마지막 안내{{본문}}</details><script>제외문구</script>';
  const text = reviewText({ ...base, chatSettings: { commands: [{ ...COMMANDS.commands![0], format: "custom", template }] } });
  assert.match(text, /필독[\s\S]*마지막 안내/);
  assert.doesNotMatch(text, /color:red|제외문구|<details/);
});
