import "./env";
import { sql } from "drizzle-orm";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as migratePostgres } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { mkdirSync, readFileSync } from "node:fs";
import { closeDb, getDb, type Database } from "../src/db";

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
  // 마이그레이션은 앱 요청의 쿼리 제한을 적용하지 않고 전용 세션 하나만 사용한다.
  const url = process.env.DATABASE_URL;
  if (!url) mkdirSync(process.env.PGLITE_DIR ?? ".data/pglite", { recursive: true });
  const client = url ? new Client({ connectionString: url, connectionTimeoutMillis: 30_000 }) : null;
  try {
    await client?.connect();
    const pg = client ? drizzle(client) : null;
    const db = pg ?? getDb();
    console.log(`[migrate] driver=${pg ? "postgres" : "pglite"}`);
    const pending = await pendingMigrations(db as Database);
    console.log(`[migrate] pending=${pending.length}`);
    for (const tag of pending) console.log(`[migrate] - ${tag}`);
    if (!dry) {
      const config = { migrationsFolder: "./drizzle" };
      if (pg) await migratePostgres(pg, config);
      else await migratePglite(db as Parameters<typeof migratePglite>[0], config);
      console.log("[migrate] done");
    }
  } finally {
    if (client) await client.end();
    else await closeDb();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
