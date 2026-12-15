import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, pointTransactions, user } from "@/db/schema";
import { getBalance, grantPoints, spendableBalance, spendPoints, type Executor } from "@/lib/points";
import { settleReplyCharge } from "./reply-charge";

/*
 * 답변 뒤 차감 정산 테스트: 메모리 PGlite에 실제 마이그레이션을 적용하고 지갑·거래 원장으로 확인한다.
 * 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

/** 드립을 가진 사용자와 캐릭터. bonus는 이벤트 보너스로 준다 */
async function seed(drips: { paid?: number; bonus?: number }) {
  const userId = `u_${nanoid(10)}`;
  await db.insert(user).values({ id: userId, name: "테스터", email: `${userId}@test.local` });
  const [character] = await db.insert(characters).values({ creatorId: userId, name: "캐릭터" }).returning({ id: characters.id });
  if (drips.paid) await grantPoints(userId, drips.paid, "charge", "충전");
  if (drips.bonus) await grantPoints(userId, drips.bonus, "event", "이벤트");
  return { userId, characterId: character.id };
}

/** 본문 n자 답변 (상태 태그 포함) */
const reply = (n: number) => `<status date="밤" location="옥상" emotion="웃음"/>\n${"가".repeat(n)}`;

/** 2026-10-30 기준 주력 모델 (Gemini 3.8 Flash 60드립·생각 미지원, 출력 100토큰당 4) */
const FLASH = { id: "gemini-3-8-flash", cost: 60, supportsReasoning: true };
/** 생각을 지원하는 모델 (DeepSeek V4 Pro 50드립, 출력 100토큰당 3·생각 100토큰당 2) */
const PRO = { id: "deepseek-v4-pro", cost: 50, supportsReasoning: true };

/** 보내기 전 기본 차감을 받고, 답변 저장 트랜잭션처럼 tx 안에서 정산한다. usage가 없으면 본문 글자 수로 추정한다 */
async function settle(
  who: { userId: string; characterId: string },
  opts: {
    base: number;
    model?: { id: string; cost: number; supportsReasoning?: boolean };
    multiplier: number;
    thinking?: "low" | "mid" | "high";
    chars: number;
    document?: boolean;
    custom?: boolean;
    usage?: { outputTokens: number; reasoningTokens: number };
    truncated?: boolean;
    bonusOnly?: boolean;
  },
  inTx?: (tx: Executor) => Promise<void>,
) {
  const spent = await spendPoints(who.userId, opts.base, "chat", "캐릭터 · 모델", { characterId: who.characterId, bonusOnly: opts.bonusOnly });
  return db.transaction(async (tx) => {
    const result = await settleReplyCharge(tx, {
      ...who,
      model: opts.model ?? FLASH,
      multiplier: opts.multiplier,
      thinking: opts.thinking ?? "low",
      usage: opts.usage,
      text: opts.document ? "- " + "가".repeat(opts.chars) : reply(opts.chars),
      layout: opts.document ? { format: opts.custom ? "custom" : "document", incomplete: true } : undefined,
      truncated: opts.truncated ?? false,
      prepaid: { total: opts.base, spent },
      bonusOnly: opts.bonusOnly ?? false,
      label: "캐릭터 · 모델",
    });
    await inTx?.(tx);
    return result;
  });
}

const ledger = async (userId: string) =>
  (
    await db
      .select({ type: pointTransactions.type, amount: pointTransactions.amount, characterId: pointTransactions.characterId, description: pointTransactions.description })
      .from(pointTransactions)
      .where(eq(pointTransactions.userId, userId))
      // 같은 시각에 생긴 거래는 유형 이름순 (chat → length → refund)
      .orderBy(pointTransactions.createdAt, pointTransactions.type)
  ).filter((t) => t.type !== "charge" && t.type !== "event");

/** 모델 사용량 (본문 토큰 + 추론 토큰) */
const used = (text: number, reasoning = 0) => ({ outputTokens: text + reasoning, reasoningTokens: reasoning });

describe("답변 뒤 차감 정산", () => {
  test("기본 출력 토큰(Gemini 1,300)을 넘은 100토큰 구간만큼 추가 차감 거래를 따로 남기고, 메시지 비용에 더한다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt, cost, paid } = await settle(who, { base: 60, multiplier: 2, chars: 3360, usage: used(2016) });
    assert.deepEqual(receipt, {
      chars: 3360,
      outputTokens: 2016,
      baseTokens: 1300,
      reasoningTokens: 0,
      estimated: false,
      base: 60,
      output: 32,
      thinking: 0,
      truncated: false,
      refunded: 0,
      balance: 908,
    });
    assert.deepEqual([cost, paid], [92, 92]);
    assert.equal(await getBalance(who.userId), 908);
    assert.deepEqual(await ledger(who.userId), [
      { type: "chat", amount: -60, characterId: who.characterId, description: "캐릭터 · 모델" },
      { type: "length", amount: -32, characterId: who.characterId, description: "캐릭터 · 모델 · 출력 2,016토큰" },
    ]);
  });

  test("1x는 길게 나와도, 2x도 기본 출력 이하면 추가 거래가 없다", async () => {
    const who = await seed({ paid: 1000 });
    const one = await settle(who, { base: 60, multiplier: 1, chars: 3700, usage: used(2220) });
    const fits = await settle(who, { base: 60, multiplier: 2, chars: 2100, usage: used(1300) });
    assert.deepEqual([one.receipt.outputTokens, one.receipt.output, one.cost, fits.receipt.output, fits.cost], [1300, 0, 60, 0, 60]);
    assert.equal(fits.receipt.balance, 880);
    assert.deepEqual((await ledger(who.userId)).map((t) => t.type), ["chat", "chat"]);
  });

  test("생각 보통·깊음은 200토큰을 넘은 추론 100토큰 구간마다 받고, 빠름·미지원 모델은 받지 않는다", async () => {
    const who = await seed({ paid: 1000 });
    const mid = await settle(who, { base: 50, model: PRO, multiplier: 2, thinking: "mid", chars: 2500, usage: used(1700, 700) });
    assert.deepEqual([mid.receipt.output, mid.receipt.reasoningTokens, mid.receipt.thinking, mid.cost], [6, 700, 10, 66]);
    const fast = await settle(who, { base: 60, multiplier: 1, thinking: "low", chars: 1500, usage: used(900, 700) });
    assert.deepEqual([fast.receipt.reasoningTokens, fast.receipt.thinking, fast.cost], [0, 0, 60]);
    const opus = { id: "claude-opus-5-5", cost: 240, supportsReasoning: true };
    const claude = await settle(who, { base: 240, model: opus, multiplier: 1, thinking: "high", chars: 1000, usage: used(1100, 600) });
    assert.deepEqual([claude.receipt.baseTokens, claude.receipt.thinking, claude.cost], [1500, 0, 240]);
    const gemini = await settle(who, { base: 60, multiplier: 2, thinking: "high", chars: 2500, usage: used(1500, 700) });
    assert.deepEqual([gemini.receipt.output, gemini.receipt.reasoningTokens, gemini.receipt.thinking, gemini.cost], [8, 0, 0, 68]);
    // 다음 대화의 기본 차감이 같은 밀리초에 기록될 수 있어 추가 차감 두 건을 직접 대조한다.
    const extras = (await ledger(who.userId)).filter((t) => t.type === "length").sort((a, b) => a.amount - b.amount);
    assert.deepEqual(extras.map((t) => [t.amount, t.description]), [
      [-16, "캐릭터 · 모델 · 출력 1,700토큰 · 생각 700토큰"],
      [-8, "캐릭터 · 모델 · 출력 1,500토큰"],
    ]);
  });

  test("잘린 문서는 목록 기호를 빼고 화면에 보인 글자 수로 환불한다", async () => {
    const who = await seed({ paid: 1000 });
    for (const custom of [true, false]) for (const chars of [999, 1000]) {
      const cut = await settle(who, { base: 60, multiplier: 1, chars, truncated: true, document: true, custom });
      assert.deepEqual([cut.receipt.chars, cut.receipt.refunded], [chars, chars < 1000 ? 60 : 0]);
    }
  });

  test("잘린 답변은 추가 차감이 없고, 본문이 1,000자 미만이면 기본 차감도 같은 묶음으로 돌려준다", async () => {
    const who = await seed({ bonus: 100, paid: 1000 });
    const long = await settle(who, { base: 60, multiplier: 4, thinking: "high", chars: 4000, usage: used(5200, 3000), truncated: true });
    assert.deepEqual([long.receipt.output, long.receipt.thinking, long.receipt.refunded, long.cost], [0, 0, 0, 60]);

    const cut = await settle(who, { base: 60, multiplier: 4, chars: 999, truncated: true });
    assert.deepEqual([cut.receipt.refunded, cut.receipt.balance, cut.receipt.output, cut.cost, cut.paid], [60, 1040, 0, 0, 0]);
    assert.deepEqual((await ledger(who.userId)).map((t) => [t.type, t.amount]), [
      ["chat", -60],
      ["chat", -60],
      ["refund", 60],
    ]);
    // 보너스부터 썼으므로 보너스 묶음(남은 40 → 차감 → 환불)이 그대로 돌아온다.
    assert.equal(await spendableBalance(who.userId, { bonusOnly: true }), 40);
  });

  test("사용자가 멈춘 답변(사용량 없음, 잘림 아님)은 본문 글자 수 × 글자당 토큰으로 추정해 센다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt } = await settle(who, { base: 60, multiplier: 2, thinking: "high", chars: 3000 });
    // Gemini 글자당 0.65토큰: 1,950토큰 → 넘친 650토큰 = 7구간 × 4. 추론은 0으로 본다.
    assert.deepEqual([receipt.outputTokens, receipt.reasoningTokens, receipt.estimated, receipt.output, receipt.thinking], [1950, 0, true, 28, 0]);
  });

  test("그사이 잔액이 줄었으면 남은 만큼만 받고(출력 몫부터), 오류 없이 답변을 저장한다", async () => {
    const who = await seed({ paid: 100 });
    const { receipt, cost } = await settle(who, { base: 60, multiplier: 4, chars: 8000, usage: used(5200) });
    assert.deepEqual([receipt.output, receipt.thinking, receipt.balance, cost], [40, 0, 0, 100]);

    const other = await seed({ paid: 120 });
    const both = await settle(other, { base: 50, model: PRO, multiplier: 2, thinking: "high", chars: 4400, usage: used(3000, 9000) });
    assert.deepEqual([both.receipt.output, both.receipt.thinking, both.receipt.reasoningTokens, both.cost], [45, 25, 6000, 120]);
  });

  test("보너스 드립만 쓸 수 있는 캐릭터는 추가 차감도 보너스에서만 받는다", async () => {
    const who = await seed({ paid: 1000, bonus: 80 });
    const { receipt, paid } = await settle(who, { base: 60, multiplier: 2, chars: 4000, usage: used(2600), bonusOnly: true });
    assert.deepEqual([receipt.output, paid], [20, 0]);
    assert.equal(await spendableBalance(who.userId), 1000);
  });

  test("답변 저장이 실패하면(트랜잭션이 되돌아가면) 추가 차감도 남지 않는다", async () => {
    const who = await seed({ paid: 1000 });
    await assert.rejects(
      settle(who, { base: 60, multiplier: 2, chars: 3360, usage: used(2016) }, async () => {
        throw new Error("저장 실패");
      }),
    );
    assert.equal(await getBalance(who.userId), 940);
    const lengthRows = await db
      .select()
      .from(pointTransactions)
      .where(and(eq(pointTransactions.userId, who.userId), eq(pointTransactions.type, "length")));
    assert.equal(lengthRows.length, 0);
  });

  test("무제한 이용권으로 기본이 0이어도 추가 차감은 정가 기준으로 받는다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt, cost } = await settle(who, { base: 0, multiplier: 2, chars: 2400, usage: used(1450) });
    assert.deepEqual([receipt.base, receipt.output, cost], [0, 8, 8]);
  });

  test("무료 모델은 추가 차감이 없다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt, cost } = await settle(who, { base: 0, model: { id: "deepseek-v4-flash", cost: 0 }, multiplier: 4, chars: 5000, usage: used(5000) });
    assert.deepEqual([receipt.output, receipt.thinking, cost], [0, 0, 0]);
  });
});
