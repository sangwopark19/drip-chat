import { AsyncLocalStorage } from "node:async_hooks";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { createPostgresDb } from "./postgres";
import * as schema from "./schema";

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

type DbState = { db: Database; close: () => Promise<void>; driver: "pglite" | "postgres" };

const globalForDb = globalThis as unknown as { __dripDb?: DbState; __areunReview?: AsyncLocalStorage<Database> };
const review = globalForDb.__areunReview ??= new AsyncLocalStorage<Database>();
export function inReview() { return review.getStore() !== undefined; }
export function runReview<T>(source: Database, action: () => T) {
  if (source === db || source === globalForDb.__dripDb?.db || inReview()) throw Error("review_database");
  return review.run(source, action);
}

/**
 * DATABASE_URL이 있으면 표준 Postgres(Supabase 등)에, 없으면 로컬 PGlite에 연결한다.
 * 두 드라이버 모두 같은 Postgres 스키마를 공유하므로 코드 변경 없이 옮길 수 있다.
 */
function createDb(): DbState {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { db, pool } = createPostgresDb(url);
    return { db: db as unknown as Database, close: () => pool.end(), driver: "postgres" };
  }
  const client = new PGlite(process.env.PGLITE_DIR ?? ".data/pglite");
  return {
    db: drizzlePglite(client, { schema }) as unknown as Database,
    close: () => client.close(),
    driver: "pglite",
  };
}

function state(): DbState {
  globalForDb.__dripDb ??= createDb();
  return globalForDb.__dripDb;
}

/** 첫 사용 시점에 연결한다 (빌드 단계에서 DB를 열지 않기 위해 지연 초기화). */
export const db: Database = new Proxy({} as Database, {
  get(_target, prop) {
    const real = getDb() as unknown as Record<PropertyKey, unknown>;
    const value = real[prop];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});

export function getDb(): Database {
  return review.getStore() ?? state().db;
}

export function dbDriver() {
  return state().driver;
}

export async function closeDb() {
  if (globalForDb.__dripDb) {
    await globalForDb.__dripDb.close();
    globalForDb.__dripDb = undefined;
  }
}

export { schema };
