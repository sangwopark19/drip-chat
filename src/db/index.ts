import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createIdleKeeper } from "./idle-keeper";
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
    // 쉬는 연결은 idle_timeout(초) 뒤 닫는다. 풀러의 클라이언트 연결 한도(200)를 인스턴스들이 쉬는 연결로 채우지 않게 한다.
    // Vercel에서는 요청이 끝나면 인스턴스가 멈춰 이 타이머가 돌지 않으므로, 연결을 돌려줄 때 그만큼 요청을 붙잡는다(idle-keeper.ts).
    const idleSeconds = Number(process.env.DATABASE_IDLE_TIMEOUT ?? 5);
    const client = postgres(url, { prepare: false, max: Number(process.env.DATABASE_POOL_MAX ?? 10), idle_timeout: idleSeconds });
    return {
      db: drizzlePostgres(withoutPipelining(client, createIdleKeeper(idleSeconds * 1000)), { schema }) as unknown as Database,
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

/**
 * 트랜잭션 밖의 쿼리를 매번 연결 하나를 예약해(sql.reserve) 실행한다. drizzle은 클라이언트의 unsafe()로 쿼리를 보낸다.
 * postgres.js는 쉬는 연결이 없으면 실행 중인 연결에 쿼리를 겹쳐 보내는데(pipelining), Supabase 트랜잭션 풀러(Supavisor)가
 * 그 응답을 잃어 요청이 끝까지 멈췄다(2026-10-16 운영: /admin 대시보드·/admin/costs, DB 연결이 active/ClientRead로 멈춤).
 * max_pipeline: 0은 postgres.js 3.4.9에서 모든 트랜잭션을 UNSAFE_TRANSACTION으로 깨뜨려(porsager/postgres#1210) 쓸 수 없다.
 * 트랜잭션(begin)은 이미 연결을 예약해 쓰므로 그대로 둔다.
 * onRelease는 연결을 돌려준 뒤(쿼리·트랜잭션이 끝난 뒤) 불린다. 운영에서는 쉬는 연결이 닫힐 때까지 요청을 붙잡는 데 쓴다.
 */
export function withoutPipelining(sql: postgres.Sql, onRelease: () => void = () => {}): postgres.Sql {
  const run = async (query: string, params: unknown[] | undefined, options: postgres.UnsafeQueryOptions | undefined, values: boolean) => {
    const reserved = await sql.reserve();
    try {
      const pending = reserved.unsafe(query, params as postgres.ParameterOrJSON<never>[] | undefined, options);
      return await (values ? pending.values() : pending);
    } finally {
      reserved.release();
      onRelease();
    }
  };
  return new Proxy(sql, {
    get(target, prop, receiver) {
      if (prop === "begin") {
        const begin = Reflect.get(target, prop, receiver) as (...args: unknown[]) => Promise<unknown>;
        return (...args: unknown[]) => begin.apply(target, args).finally(onRelease);
      }
      if (prop !== "unsafe") return Reflect.get(target, prop, receiver);
      return (query: string, params?: unknown[], options?: postgres.UnsafeQueryOptions) => ({
        values: () => run(query, params, options, true),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          run(query, params, options, false).then(resolve, reject),
      });
    },
  });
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
