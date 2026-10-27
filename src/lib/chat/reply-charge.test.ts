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

/** 보내기 전 기본 차감을 받고, 답변 저장 트랜잭션처럼 tx 안에서 정산한다 */
async function settle(
  who: { userId: string; characterId: string },
  opts: { base: number; modelCost?: number; outputLevel: number; chars: number; truncated?: boolean; bonusOnly?: boolean },
  inTx?: (tx: Executor) => Promise<void>,
) {
  const spent = await spendPoints(who.userId, opts.base, "chat", "캐릭터 · 모델", { characterId: who.characterId, bonusOnly: opts.bonusOnly });
  return db.transaction(async (tx) => {
    const result = await settleReplyCharge(tx, {
      ...who,
      modelCost: opts.modelCost ?? opts.base,
      outputLevel: opts.outputLevel,
      text: reply(opts.chars),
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
      .select({ type: pointTransactions.type, amount: pointTransactions.amount, characterId: pointTransactions.characterId })
      .from(pointTransactions)
      .where(eq(pointTransactions.userId, userId))
      // 같은 시각에 생긴 거래는 유형 이름순 (chat → length → refund)
      .orderBy(pointTransactions.createdAt, pointTransactions.type)
  ).filter((t) => t.type !== "charge" && t.type !== "event");

describe("답변 뒤 차감 정산", () => {
  test("'길게'는 1,500자를 넘은 본문만큼 답변 길이 거래를 따로 남기고, 메시지 비용에 더한다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt, cost, paid } = await settle(who, { base: 60, outputLevel: 3, chars: 3360 });
    assert.deepEqual(receipt, { chars: 3360, base: 60, length: 54, truncated: false, refunded: 0, balance: 886 });
    assert.deepEqual([cost, paid], [114, 114]);
    assert.equal(await getBalance(who.userId), 886);
    assert.deepEqual(await ledger(who.userId), [
      { type: "chat", amount: -60, characterId: who.characterId },
      { type: "length", amount: -54, characterId: who.characterId },
    ]);
  });

  test("'보통'은 길게 나와도, '길게'도 1,500자 이하면 추가 거래가 없다", async () => {
    const who = await seed({ paid: 1000 });
    const normal = await settle(who, { base: 60, outputLevel: 2, chars: 3700 });
    const short = await settle(who, { base: 60, outputLevel: 3, chars: 1599 });
    assert.deepEqual([normal.receipt.length, normal.cost, short.receipt.length, short.cost], [0, 60, 0, 60]);
    assert.equal(short.receipt.balance, 880);
    assert.deepEqual((await ledger(who.userId)).map((t) => t.type), ["chat", "chat"]);
  });

  test("잘린 답변은 추가 차감이 없고, 본문이 1,000자 미만이면 기본 차감도 같은 묶음으로 돌려준다", async () => {
    const who = await seed({ bonus: 100, paid: 1000 });
    const long = await settle(who, { base: 60, outputLevel: 4, chars: 4000, truncated: true });
    assert.deepEqual([long.receipt.length, long.receipt.refunded, long.cost], [0, 0, 60]);

    const cut = await settle(who, { base: 60, outputLevel: 4, chars: 999, truncated: true });
    assert.deepEqual(cut.receipt, { chars: 999, base: 60, length: 0, truncated: true, refunded: 60, balance: 1040 });
    assert.deepEqual([cut.cost, cut.paid], [0, 0]);
    assert.deepEqual((await ledger(who.userId)).map((t) => [t.type, t.amount]), [
      ["chat", -60],
      ["chat", -60],
      ["refund", 60],
    ]);
    // 보너스부터 썼으므로 보너스 묶음(남은 40 → 차감 → 환불)이 그대로 돌아온다.
    assert.equal(await spendableBalance(who.userId, { bonusOnly: true }), 40);
  });

  test("사용자가 멈춘 답변(잘림 아님)은 받은 글자까지 센다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt } = await settle(who, { base: 240, outputLevel: 4, chars: 2050, truncated: false });
    assert.equal(receipt.length, 5 * 12);
  });

  test("그사이 잔액이 줄었으면 남은 만큼만 받는다 (오류 없이 답변을 저장한다)", async () => {
    const who = await seed({ paid: 100 });
    const { receipt, cost } = await settle(who, { base: 60, outputLevel: 4, chars: 6000 });
    assert.deepEqual([receipt.length, receipt.balance, cost], [40, 0, 100]);
  });

  test("보너스 드립만 쓸 수 있는 캐릭터는 추가 차감도 보너스에서만 받는다", async () => {
    const who = await seed({ paid: 1000, bonus: 80 });
    const { receipt, paid } = await settle(who, { base: 60, outputLevel: 3, chars: 3600, bonusOnly: true });
    assert.deepEqual([receipt.length, paid], [20, 0]);
    assert.equal(await spendableBalance(who.userId), 1000);
  });

  test("답변 저장이 실패하면(트랜잭션이 되돌아가면) 추가 차감도 남지 않는다", async () => {
    const who = await seed({ paid: 1000 });
    await assert.rejects(
      settle(who, { base: 60, outputLevel: 3, chars: 3360 }, async () => {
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

  test("무제한 이용권으로 기본이 0이어도 답변 길이는 정가 기준으로 받는다", async () => {
    const who = await seed({ paid: 1000 });
    const { receipt, cost } = await settle(who, { base: 0, modelCost: 60, outputLevel: 3, chars: 2000 });
    assert.deepEqual([receipt.base, receipt.length, cost], [0, 15, 15]);
  });
});
