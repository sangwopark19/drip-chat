import assert from "node:assert/strict";
import { test } from "node:test";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/*
 * Supabase는 public 테이블을 Data API(anon·authenticated)에 노출한다. RLS가 꺼진 테이블은 anon 키만으로 읽고 고칠 수 있으므로
 * 새 테이블에도 .enableRLS()를 빠뜨리지 않았는지 확인한다. 실행: pnpm test
 */

test("모든 테이블이 RLS를 켠다", () => {
  const tables = Object.values(schema).filter((value): value is PgTable => is(value, PgTable));
  assert.ok(tables.length > 0);
  const missing = tables.map(getTableConfig).filter((config) => !config.enableRLS).map((config) => config.name);
  assert.deepEqual(missing, [], `pgTable(...).enableRLS()가 빠진 테이블: ${missing.join(", ")}`);
});
