import "./env";
import { sql } from "drizzle-orm";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { mkdirSync, readFileSync } from "node:fs";
import { closeDb, dbDriver, getDb, type Database } from "../src/db";

// --dry: 적용하지 않고 대기 중인 마이그레이션만 출력한다 (운영 반영 워크플로가 읽는다).
const dry = process.argv.includes("--dry");

/**
 * 아직 적용하지 않은 마이그레이션 태그. drizzle 마이그레이터와 같은 기준으로,
 * 마지막 적용 기록의 created_at보다 늦은 journal 항목을 고른다. 기록 테이블이 없으면 전부 대기다.
 */
async function pendingMigrations(db: Database): Promise<string[]> {
  const journal = JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string; when: number }[] };
  let last = 0;
  try {
    const result = await db.execute(sql`select max(created_at) as last from drizzle.__drizzle_migrations`);
    const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { last: string | number | null }[];
    last = Number(rows[0]?.last ?? 0);
  } catch (err) {
    // drizzle은 드라이버 오류를 cause로 감싼다. 42P01 테이블 없음, 3F000 스키마 없음.
    const code = (err as { cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
    if (code !== "42P01" && code !== "3F000") throw err;
  }
  return journal.entries.filter((entry) => entry.when > last).map((entry) => entry.tag);
}

async function main() {
  if (!process.env.DATABASE_URL) mkdirSync(process.env.PGLITE_DIR ?? ".data/pglite", { recursive: true });
  const db = getDb();
  const driver = dbDriver();
  console.log(`[migrate] driver=${driver}`);
  const pending = await pendingMigrations(db);
  console.log(`[migrate] pending=${pending.length}`);
  for (const tag of pending) console.log(`[migrate] - ${tag}`);
  if (!dry) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const run = driver === "pglite" ? migratePglite : (migratePostgres as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await run(db as any, { migrationsFolder: "./drizzle" });
    console.log("[migrate] done");
  }
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});
