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
    // 한 연결에 쿼리를 겹쳐 보내면(pipelining) 풀러가 뒤 쿼리 응답을 잃어 요청이 끝까지 멈출 수 있다.
    // 실측(2026-10-16): 인자 없는 쿼리 3개를 한꺼번에 부르는 /admin/costs가 매번 멈췄고, 같은 함수 인스턴스의 다른 요청까지 시간 초과됐다.
    // 연결마다 한 번에 쿼리 하나만 보낸다 (max_pipeline은 postgres.js 런타임 옵션이지만 타입 정의에는 빠져 있다).
    const options: NonNullable<Parameters<typeof postgres>[1]> & { max_pipeline: number } = {
      prepare: false,
      max: Number(process.env.DATABASE_POOL_MAX ?? 10),
      max_pipeline: 0,
    };
    const client = postgres(url, options);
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
