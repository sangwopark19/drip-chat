import "./env";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { mkdirSync } from "node:fs";
import { closeDb, dbDriver, getDb } from "../src/db";

async function main() {
  if (!process.env.DATABASE_URL) mkdirSync(process.env.PGLITE_DIR ?? ".data/pglite", { recursive: true });
  const db = getDb();
  const driver = dbDriver();
  console.log(`[migrate] driver=${driver}`);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const run = driver === "pglite" ? migratePglite : (migratePostgres as any);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await run(db as any, { migrationsFolder: "./drizzle" });
  console.log("[migrate] done");
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});
