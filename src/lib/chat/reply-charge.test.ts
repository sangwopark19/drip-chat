import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, pointTransactions, user } from "@/db/schema";
import { OUTPUT_MULTIPLIERS, THINKING_EFFORTS } from "@/lib/config";
import { getBalance, grantPoints, InsufficientPointsError, spendableBalance, spendPoints, type Executor } from "@/lib/points";
import { messageCost } from "./pricing";
import { settleReplyCharge } from "./reply-charge";

/*
 * 차감 확정 테스트: 메모리 PGlite에 실제 마이그레이션을 적용하고 지갑·거래 원장으로 확인한다.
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

/** 길이 고정가 40% 모델, 25% 모델, 생각을 지원하는 모델, 무료 모델 */
const FLASH = { id: "gemini-3-8-flash", cost: 60, tier: "standard", supportsReasoning: true };
const OPUS = { id: "claude-opus-5-5", cost: 200, tier: "premium", supportsReasoning: true };
const PRO = { id: "deepseek-v4-pro", cost: 50, tier: "standard", supportsReasoning: true };
const FREE = { id: "deepseek-v4-flash", cost: 0, tier: "free", supportsReasoning: true };

type Quote = Partial<Omit<Parameters<typeof messageCost>[0], "model">>;
const quote = (model: typeof FLASH, opts: Quote = {}) =>
  messageCost({ model, multiplier: 1, thinking: "low", unlimitedPass: false, noteExtended: false, memoryChunks: 0, ...opts });

/** 화면에 보인 값(price.total)을 받고, 답변 저장 트랜잭션처럼 tx 안에서 확정한다. usage가 없으면 본문 글자 수로 추정한다 */
async function settle(
  who: { userId: string; characterId: string },
  opts: {
    price: ReturnType<typeof messageCost>;
    model?: { id: string };
    chars: number;
    document?: boolean;
    custom?: boolean;
    usage?: { outputTokens: number; reasoningTokens: number };
    truncated?: boolean;
    bonusOnly?: boolean;
  },
  inTx?: (tx: Executor) => Promise<void>,
) {
  const spent = await spendPoints(who.userId, opts.price.total, "chat", "캐릭터 · 모델", { characterId: who.characterId, bonusOnly: opts.bonusOnly });
  return db.transaction(async (tx) => {
    const result = await settleReplyCharge(tx, {
      ...who,
      modelId: opts.model?.id ?? FLASH.id,
      fixed: opts.price,
      usage: opts.usage,
      text: opts.document ? "- " + "가".repeat(opts.chars) : reply(opts.chars),
      layout: opts.document ? { format: opts.custom ? "custom" : "document", incomplete: true } : undefined,
      truncated: opts.truncated ?? false,
      prepaid: { total: opts.price.total, spent },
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
      // 같은 시각에 생긴 거래는 유형 이름순 (chat → refund)
      .orderBy(pointTransactions.createdAt, pointTransactions.type)
  ).filter((t) => t.type !== "charge" && t.type !== "event");

/** 모델 사용량 (본문 토큰 + 추론 토큰) */
const used = (text: number, reasoning = 0) => ({ outputTokens: text + reasoning, reasoningTokens: reasoning });

describe("보내기 전에 본 값 = 실제 차감", () => {
  test("모델·길이·생각·유저노트·세부기억·이용권을 어떻게 섞어도, 답변이 얼마나 길어도 본 값만 나간다", async () => {
    const who = await seed({ paid: 1_000_000 });
    let balance = 1_000_000;
    for (const model of [FLASH, OPUS, PRO, FREE]) {
      for (const multiplier of OUTPUT_MULTIPLIERS) {
        for (const { value: thinking } of THINKING_EFFORTS) {
          const options = { noteExtended: multiplier > 1, memoryChunks: thinking === "high" ? 20 : 0, unlimitedPass: thinking === "mid" };
          const price = quote(model, { multiplier, thinking, ...options });
          // 상한까지 다 쓴 답변과 추론 (전에는 여기서 더 받았다)
          const { receipt, cost, paid } = await settle(who, { price, model, chars: 12_000, usage: used(8000, 6000) });
          balance -= price.total;
          const shown = `${model.id} ${multiplier}배 ${thinking}`;
          assert.deepEqual([cost, paid, receipt.balance], [price.total, price.total, balance], shown);
          assert.equal(receipt.base + receipt.output + receipt.thinking - receipt.refunded, price.total, shown);
          assert.deepEqual([receipt.output, receipt.thinking, receipt.returned], [price.length, price.thinking, 0], shown);
        }
      }
    }
    assert.equal(await getBalance(who.userId), balance);
    assert.deepEqual([...new Set((await ledger(who.userId)).map((t) => t.type))], ["chat"]);
  });

  test("짧게 끝난 답변과 사용자가 멈춘 답변(사용량 없음)도 본 값 그대로다", async () => {
    const who = await seed({ paid: 1000 });
    const price = quote(FLASH, { multiplier: 2 });
    const short = await settle(who, { price, chars: 300, usage: used(200) });
    const stopped = await settle(who, { price, chars: 3000 });
    assert.deepEqual([short.cost, stopped.cost, stopped.receipt.estimated, stopped.receipt.outputTokens], [84, 84, true, 1950]);
    assert.equal(stopped.receipt.balance, 1000 - 84 * 2);
  });

  test("잔액이 본 값보다 적으면 차감 자체를 하지 않는다", async () => {
    const who = await seed({ paid: 83 });
    await assert.rejects(settle(who, { price: quote(FLASH, { multiplier: 2 }), chars: 100 }), InsufficientPointsError);
    assert.equal(await getBalance(who.userId), 83);
  });
});

describe("잘린 답변 돌려주기", () => {
  test("본문이 1,000자 미만이면 받은 금액 전부를 쓴 묶음으로 돌려준다", async () => {
    const who = await seed({ bonus: 100, paid: 1000 });
    const price = quote(FLASH, { multiplier: 4, noteExtended: true });
    const cut = await settle(who, { price, chars: 999, truncated: true });
    assert.deepEqual([price.total, cut.receipt.refunded, cut.receipt.returned, cut.cost, cut.paid, cut.receipt.balance], [137, 137, 137, 0, 0, 1100]);
    assert.equal(cut.receipt.base + cut.receipt.output + cut.receipt.thinking - cut.receipt.refunded, 0);
    assert.deepEqual((await ledger(who.userId)).map((t) => [t.type, t.amount]), [["chat", -137], ["refund", 137]]);
    assert.equal(await spendableBalance(who.userId, { bonusOnly: true }), 100);
  });

  test("1,000자 이상이면 길이·생각 고정가를 돌려준다. 1배는 돌려줄 몫이 없다", async () => {
    const who = await seed({ bonus: 20, paid: 1000 });
    const price = quote(PRO, { multiplier: 2, thinking: "high" });
    assert.deepEqual([price.base, price.length, price.thinking, price.total], [50, 13, 10, 73]);
    const cut = await settle(who, { price, model: PRO, chars: 4000, usage: used(5200, 3000), truncated: true });
    const { base, output, thinking, refunded, returned, balance } = cut.receipt;
    assert.deepEqual({ base, output, thinking, refunded, returned, balance }, { base: 50, output: 0, thinking: 0, refunded: 0, returned: 23, balance: 970 });
    // 보너스 20 + 유료 53을 썼고, 나중에 쓴 유료 몫부터 돌려준다.
    assert.deepEqual([cut.cost, cut.paid], [50, 30]);
    const plain = await settle(who, { price: quote(FLASH), chars: 4000, usage: used(1600), truncated: true });
    assert.deepEqual([plain.cost, plain.receipt.returned, plain.receipt.truncated], [60, 0, true]);
    assert.deepEqual((await ledger(who.userId)).filter((t) => t.type === "refund").map((t) => [t.amount, t.description]), [[23, "잘린 답변 환불 · 캐릭터 · 모델"]]);
  });

  test("잘린 문서는 목록 기호를 빼고 화면에 보인 글자 수로 판단한다", async () => {
    const who = await seed({ paid: 1000 });
    for (const custom of [true, false]) for (const chars of [999, 1000]) {
      const cut = await settle(who, { price: quote(FLASH), chars, truncated: true, document: true, custom });
      assert.deepEqual([cut.receipt.chars, cut.receipt.refunded], [chars, chars < 1000 ? 60 : 0]);
    }
  });

  test("이용권으로 기본이 0이어도 길이 고정가만 정확히 돌아온다", async () => {
    const who = await seed({ paid: 1000 });
    const price = quote(FLASH, { multiplier: 2, unlimitedPass: true });
    const cut = await settle(who, { price, chars: 2400, truncated: true });
    assert.deepEqual([price.total, cut.receipt.base, cut.receipt.returned, cut.cost, cut.receipt.balance], [24, 0, 24, 0, 1000]);
  });

  test("보너스만 쓸 수 있는 캐릭터는 유료분을 건드리지 않는다", async () => {
    const who = await seed({ paid: 1000, bonus: 90 });
    const { paid, receipt } = await settle(who, { price: quote(FLASH, { multiplier: 2 }), chars: 4000, bonusOnly: true, truncated: true });
    assert.deepEqual([paid, receipt.returned], [0, 24]);
    assert.equal(await spendableBalance(who.userId, { bonusOnly: true }), 30);
  });

  test("답변 저장이 실패하면(트랜잭션이 되돌아가면) 돌려준 거래도 남지 않는다", async () => {
    const who = await seed({ paid: 1000 });
    await assert.rejects(
      settle(who, { price: quote(FLASH, { multiplier: 2 }), chars: 3360, truncated: true }, async () => {
        throw new Error("저장 실패");
      }),
    );
    assert.equal(await getBalance(who.userId), 916);
    assert.deepEqual((await ledger(who.userId)).map((t) => t.type), ["chat"]);
  });
});
