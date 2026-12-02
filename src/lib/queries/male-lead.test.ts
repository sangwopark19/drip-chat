import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, user } from "@/db/schema";
import { maleLeadWhere } from "@/lib/queries/male-lead";

/*
 * 오늘의 남주 판정(maleLeadWhere): 메모리 PGlite에 실제 마이그레이션을 적용하고 캐릭터 행으로 확인한다.
 * 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

/** [이름, 성별 칸(undefined면 칸 없음), 관계 장르, 남주인지] */
const CASES: [string, string | undefined, string, boolean][] = [
  ["남성 HL", "남성", "hl", true],
  ["남자 커플링 없음", "남자", "none", true],
  ["영문 Male", "Male", "both", true],
  ["영문 man", "man", "", true],
  ["여성 BL", "여성", "bl", false],
  ["영문 female", "female", "hl", false],
  ["영문 Woman", "Woman", "both", false],
  ["빈칸 BL", "", "bl", true],
  ["빈칸 HL", "", "hl", true],
  ["공백 BL·HL 모두", "   ", "both", true],
  ["칸 없음 HL", undefined, "hl", true],
  ["빈칸 커플링 없음", "", "none", false],
  // GL은 상대역이 여자라 성별 칸이 비어도 남주로 보지 않는다
  ["빈칸 GL", "", "gl", false],
  ["칸 없음 GL", undefined, "gl", false],
  ["빈칸 초안", "", "", false],
  ["무성 HL", "무성", "hl", false],
  // 단어 일부(human의 man)는 남성으로 보지 않는다
  ["영문 human", "human", "hl", false],
  // 다시 저장해 성별 칸이 상세 프롬프트 첫 줄로 옮겨진 캐릭터 (이름 앞 '프롬프트:'로 구분)
  ["프롬프트:여성 BL·HL 모두", undefined, "both", false],
  ["프롬프트:남성 커플링 없음", undefined, "none", true],
];

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: "u_creator", name: "제작자", email: "creator@test.local" });
  await db.insert(characters).values(
    CASES.map(([name, gender, pairing]) => ({
      creatorId: "u_creator",
      name,
      pairing,
      details: gender === undefined ? {} : { gender },
      systemPrompt: name.startsWith("프롬프트:") ? `성별: ${name.slice(5).split(" ")[0]}\n나이: 27세\n\n# 캐릭터 시트` : "",
    })),
  );
});
after(() => closeDb());

describe("오늘의 남주 판정", () => {
  test("성별 칸이 앞서고, 칸이 비었으면 BL·HL·BL·HL 모두 작품을 남성으로 본다", async () => {
    const rows = await db.select({ name: characters.name }).from(characters).where(maleLeadWhere());
    const male = new Set(rows.map((r) => r.name));
    for (const [name, , , expected] of CASES) assert.equal(male.has(name), expected, name);
  });
});
