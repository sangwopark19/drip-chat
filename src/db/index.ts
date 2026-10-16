import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

type DbState = { db: Database; close: () => Promise<void>; driver: "pglite" | "postgres" };

const globalForDb = globalThis as unknown as { __dripDb?: DbState };

/**
 * DATABASE_URL이 있으면 표준 Postgres(Supabase 등)에, 없으면 로컬 PGlite에 연결한다.
 * 두 드라이버 모두 같은 Postgres 스키마를 공유하므로 코드 변경 없이 옮길 수 있다.
 */
function createDb(): DbState {
  const url = process.env.DATABASE_URL;
  if (url) {
    // Supabase 트랜잭션 풀러(6543)는 prepared statement를 지원하지 않는다.
    // max_pipeline: 0으로 파이프라이닝을 끄면 postgres.js 3.4.9의 트랜잭션이 연결을 예약하지 못해 모두 UNSAFE_TRANSACTION으로 실패한다
    // (porsager/postgres#1210). 풀러에서 멈추는 쿼리 묶음은 부르는 쪽에서 한 번에 하나씩 보낸다 (lib/queries/admin.ts adminAiCosts).
    const client = postgres(url, { prepare: false, max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
    return {
      db: drizzlePostgres(client, { schema }) as unknown as Database,
      close: () => client.end(),
      driver: "postgres",
    };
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
    const real = state().db as unknown as Record<PropertyKey, unknown>;
    const value = real[prop];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});

export function getDb(): Database {
  return state().db;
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
