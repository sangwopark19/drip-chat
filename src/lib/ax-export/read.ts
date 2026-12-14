import "server-only";
import { is, lt, sql, type SQL } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { db, dbDriver } from "@/db";
import * as schema from "@/db/schema";
import { axReadLog } from "@/db/schema";
import { AX_EXPORT, AX_SECRET_COLUMN, axPersonalEnabled } from "./tables";

/*
 * 사내 업무 플랫폼(AX)이 아른의 업무 표를 읽어 가는 길의 본체. AX가 10분마다 당겨 가 사본을 만든다(읽기 전용).
 * 계약은 자사몰(엑스스퀘어)의 읽기 길과 같다.
 *
 * - 표를 주지 않으면 읽을 수 있는 표·칸 목록, 주면 그 표의 줄을 준다.
 * - 줄은 (바뀐 시각 칸, 기본 키) 순서로 주고, 응답의 next를 after로 넘기면 이어 읽는다. next가 null이면 끝이다.
 * - 바뀐 시각 칸(cursor)은 updated_at, 없으면 created_at, 둘 다 없으면 없다(받는 쪽이 하루 한 번 통째로 읽는다).
 * - 이어 읽기는 안전 경계(settled_before) 앞의 줄만 준다. 아직 끝나지 않은 트랜잭션이 나중에 커밋하는 줄이 이미 지나간 자리 앞에
 *   놓여 빠지는 일을 막는다. settled: false는 하루 한 번 전수 대사용으로 경계 없이 다 준다.
 * - 한 응답은 2MB에서 끊는다(Vercel 응답 한도 4.5MB). 그래서 짧은 쪽에도 next가 올 수 있다.
 * - 무엇이 나가는지는 tables.ts의 허용 목록이 정한다. 요청의 표·칸 이름은 그 목록에 있는 것만 SQL에 들어간다.
 */

export type AxColumn = { name: string; type: string };
export type AxTable = { name: string; key: string[]; cursor: string | null; columns: AxColumn[] };
export type AxRead = {
  table: string | null;
  columns: string[] | null;
  after: { at?: unknown; key?: unknown } | null;
  where: Record<string, unknown[]> | null;
  limit: number;
  settled: boolean | null;
};
export type AxPage = {
  table: string;
  key: string[];
  cursor: string | null;
  rows: Record<string, unknown>[];
  settled_before: string | null;
  next: { at: unknown; key: Record<string, unknown> } | null;
};

/** 요청이 잘못됐다(400). 그 밖의 오류는 읽기 실패(502)다 */
export class AxReadInvalid extends Error {}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_WHERE_VALUES = 1000;
/**
 * 안전 경계의 여유. updated_at은 앱 시계(new Date())로 찍고 연결을 기다린 뒤 DB에 닿으므로, 진행 중 트랜잭션의 시작 시각보다
 * 이만큼 더 앞에서 끊는다. 남는 차이는 AX의 하루 한 번 전수 대사가 고친다.
 */
const SETTLE_MARGIN_SECONDS = 60;
export const AX_LOG_RETENTION_DAYS = 730;
const TABLE_PATTERN = /^public\.[a-z_][a-z0-9_]{0,62}$/;
const COLUMN_PATTERN = /^[a-z_][a-z0-9_]{0,62}$/;

type Source = AxTable & { table: string; exprs: Record<string, string> };

const castType = (type: string) => (type === "serial" ? "integer" : type === "bigserial" ? "bigint" : type);

function sourceOf(config: ReturnType<typeof getTableConfig>, personal: boolean): Source | null {
  const rule = AX_EXPORT[config.name];
  if (!rule) return null;
  const allowed = new Set([...rule.columns, ...(personal ? (rule.personal ?? []) : [])]);
  const columns = config.columns
    .filter((c) => allowed.has(c.name) && !AX_SECRET_COLUMN.test(c.name))
    .map((c) => ({ name: c.name, type: castType(c.getSQLType()) }));
  const own = config.columns.filter((c) => c.primary).map((c) => c.name);
  const key = own.length ? own : (config.primaryKeys[0]?.columns.map((c) => c.name) ?? []);
  const names = new Set(columns.map((c) => c.name));
  // 기본 키가 없거나 기본 키 칸이 가려진 표는 줄을 가릴 수 없어 내보내지 않는다
  if (!key.length || !key.every((k) => names.has(k))) return null;
  const stamp = (name: string) => config.columns.some((c) => c.name === name && c.notNull && c.getSQLType().includes("with time zone"));
  const cursor = stamp("updated_at") && names.has("updated_at") ? "updated_at" : stamp("created_at") && names.has("created_at") ? "created_at" : null;
  const derived = Object.entries(rule.derive ?? {});
  return {
    name: `public.${config.name}`,
    table: config.name,
    key,
    cursor,
    columns: [...columns, ...derived.map(([name, d]) => ({ name, type: d.type }))],
    exprs: Object.fromEntries(derived.map(([name, d]) => [name, d.sql])),
  };
}

function sources(personal = axPersonalEnabled()): Source[] {
  return Object.values(schema)
    .flatMap((value) => (is(value, PgTable) ? [sourceOf(getTableConfig(value), personal)] : []))
    .filter((s): s is Source => s !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** 내보내는 표와 칸(허용 목록을 스키마에 맞춘 것) */
export function axTables(personal = axPersonalEnabled()): AxTable[] {
  return sources(personal).map(({ name, key, cursor, columns }) => ({ name, key, cursor, columns }));
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isScalar = (value: unknown): value is string | number | boolean => ["string", "number", "boolean"].includes(typeof value);

/** 요청 본문을 확인한다. 모양이 틀리면 null */
export function parseAxRead(input: Record<string, unknown>): AxRead | null {
  const { table = null, columns = null, after = null, where = null, limit = 500, settled = null } = input;
  if (table !== null && (typeof table !== "string" || !TABLE_PATTERN.test(table))) return null;
  if (columns !== null && (!Array.isArray(columns) || columns.length > 200 || !columns.every((c) => typeof c === "string" && COLUMN_PATTERN.test(c)))) return null;
  if (after !== null && !isObject(after)) return null;
  if (where !== null && (!isObject(where) || !Object.values(where).every(Array.isArray))) return null;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 1000) return null;
  if (settled !== null && typeof settled !== "boolean") return null;
  return { table, columns: columns as string[] | null, after, where: where as Record<string, unknown[]> | null, limit, settled };
}

/** db.execute 결과를 행 배열로 (postgres-js는 배열, PGlite는 { rows }) */
async function rowsOf<T>(query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

/** Postgres 오류 코드. drizzle이 감싼 오류는 cause에 있다 */
function pgCode(error: unknown): string {
  const own = (error as { code?: unknown } | null)?.code;
  const inner = (error as { cause?: { code?: unknown } } | null)?.cause?.code;
  return String(own ?? inner ?? "");
}

const typed = (value: string | number | boolean, type: string) => sql`${String(value)}::${sql.raw(type)}`;

/** 이어 읽을 자리 뒤의 줄만: (바뀐 시각, 기본 키…) > (after) */
function afterCondition(source: Source, order: string[], after: NonNullable<AxRead["after"]>): SQL {
  const key = isObject(after.key) ? after.key : null;
  const values = order.map((col) => (col === source.cursor ? after.at : key?.[col]));
  if (!key || !values.every(isScalar)) throw new AxReadInvalid("invalid_cursor");
  const types = new Map(source.columns.map((c) => [c.name, c.type]));
  const left = sql.join(order.map((col) => sql.identifier(col)), sql`, `);
  const right = sql.join(order.map((col, i) => typed(values[i] as string, types.get(col)!)), sql`, `);
  return sql`(${left}) > (${right})`;
}

/** 칸 값으로 거르기: {칸: [값…]} */
function whereConditions(source: Source, where: Record<string, unknown[]>): SQL[] {
  return Object.entries(where).map(([col, values]) => {
    const column = source.columns.find((c) => c.name === col && !(col in source.exprs));
    if (!column || values.length > MAX_WHERE_VALUES || !values.every(isScalar)) throw new AxReadInvalid("invalid_where");
    const list = JSON.stringify(values.map(String));
    return sql`${sql.identifier(col)} = any(array(select jsonb_array_elements_text(${list}::jsonb))::${sql.raw(column.type)}[])`;
  });
}

/**
 * 진행 중인 트랜잭션이 더는 앞에 끼어들 수 없는 시각. pg_stat_activity의 가장 오래된 트랜잭션 시작 시각에서 여유를 뺀다.
 * 다른 세션의 시작 시각은 pg_read_all_stats 권한이 있어야 보인다. 없으면 경계를 믿을 수 없으므로 읽기를 실패시킨다.
 * 1시간 넘게 잡힌 트랜잭션은 경계를 더 잡아 두지 않는다. 로컬 PGlite는 연결이 하나라 지금 시각에서 여유만 뺀다.
 */
async function settledBefore(): Promise<string> {
  const margin = sql.raw(`interval '${SETTLE_MARGIN_SECONDS} seconds'`);
  if (dbDriver() === "pglite") {
    const [row] = await rowsOf<{ at: string }>(sql`select to_jsonb(clock_timestamp() - ${margin}) #>> '{}' as at`);
    return row.at;
  }
  const [row] = await rowsOf<{ at: string | null; visible: boolean }>(sql`
    select to_jsonb(greatest(min(a.xact_start), clock_timestamp() - interval '1 hour') - ${margin}) #>> '{}' as at,
           (select r.rolsuper or pg_has_role(current_user, 'pg_read_all_stats', 'member') from pg_roles r where r.rolname = current_user) as visible
      from pg_stat_activity a
     where a.datname = current_database() and a.xact_start is not null and a.backend_type <> 'autovacuum worker'`);
  if (!row?.visible || !row.at) throw new Error("ax_read_horizon_unavailable");
  return row.at;
}

/** 행 사이의 쉼표와 다음 위치까지 직렬화한 크기로 제한한다. 너무 큰 단일 행은 순서 칸만 남겨 다음 행으로 진행한다. */
function pageOf(source: Source, settled: string | null, found: { doc: Record<string, unknown> }[], limit: number): AxPage {
  const { name: table, key, cursor } = source;
  const page: AxPage = { table, key, cursor, rows: [], settled_before: settled, next: null };
  let bytes = 0;
  for (const { doc } of found) {
    const keys = Object.fromEntries(key.map((k) => [k, doc[k]]));
    const at = cursor ? doc[cursor] : null;
    const next = { at, key: keys };
    const header = Buffer.byteLength(JSON.stringify({ ...page, rows: [], next }));
    let row = doc;
    let size = Buffer.byteLength(JSON.stringify(row));
    if (header + size > MAX_BYTES) {
      row = { ...keys, ...(cursor ? { [cursor]: at } : {}), _ax_read_omitted: "oversize_row" };
      size = Buffer.byteLength(JSON.stringify(row));
      if (header + size > MAX_BYTES) throw new Error("ax_key_too_large");
    }
    if (page.rows.length) bytes += 1;
    if (header + bytes + size > MAX_BYTES) break;
    page.rows.push(row);
    page.next = next;
    bytes += size;
  }
  if (found.length < limit && page.rows.length === found.length) page.next = null;
  return page;
}

async function logRead(values: typeof axReadLog.$inferInsert) {
  await db.insert(axReadLog).values(values);
}

/** 줄이 나가지 않은 요청(거절·실패)의 기록. 이름만 남기고, 기록이 실패해도 응답을 바꾸지 않는다 */
export async function noteAxRead(outcome: "rejected" | "failed", input: Record<string, unknown> | null) {
  const names = (value: unknown) => (Array.isArray(value) ? value.filter((c): c is string => typeof c === "string" && COLUMN_PATTERN.test(c)).slice(0, 200) : null);
  const table = typeof input?.table === "string" && TABLE_PATTERN.test(input.table) ? input.table : null;
  const filters = isObject(input?.where) ? names(Object.keys(input.where)) : null;
  await logRead({ outcome, tableName: table, columnNames: names(input?.columns), filterColumns: filters }).catch(() => undefined);
}

/** 표 목록: 표마다 기본 키·바뀐 시각 칸·어림 줄 수·칸 */
export async function axCatalog() {
  const estimates = await rowsOf<{ name: string; rows: string | number | null }>(sql`
    select c.relname as name, nullif(greatest(c.reltuples, -1)::bigint, -1) as rows
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'`);
  const count = new Map(estimates.map((e) => [e.name, e.rows === null ? null : Number(e.rows)]));
  const tables = sources().map((s) => ({ name: s.name, key: s.key, cursor: s.cursor, rows: count.get(s.table) ?? null, columns: s.columns }));
  await logRead({ outcome: "ok" });
  return { tables };
}

/** 표 하나의 줄을 한 쪽 읽는다 */
export async function axRead(read: AxRead & { table: string }): Promise<AxPage> {
  const source = sources().find((s) => s.name === read.table);
  if (!source) throw new AxReadInvalid("unknown_table");
  const order = source.cursor ? [source.cursor, ...source.key] : source.key;
  if (read.columns?.some((name) => !source.columns.some((c) => c.name === name))) throw new AxReadInvalid("unknown_column");
  const wanted = source.columns.filter((c) => !read.columns || read.columns.includes(c.name) || order.includes(c.name));
  const conditions: SQL[] = [];
  if (read.after) conditions.push(afterCondition(source, order, read.after));
  if (read.where) conditions.push(...whereConditions(source, read.where));
  // 값으로 거른 다시 읽기는 지금 보이는 것을 그대로 주고, 이어 읽기만 안전 경계를 쓴다
  const settled = source.cursor && (read.settled ?? read.where === null) ? await settledBefore() : null;
  if (settled) conditions.push(sql`${sql.identifier(source.cursor!)} < ${settled}::timestamptz`);

  const select = sql.join(
    wanted.map((c) => (c.name in source.exprs ? sql`(${sql.raw(source.exprs[c.name])}) as ${sql.identifier(c.name)}` : sql.identifier(c.name))),
    sql`, `,
  );
  const filter = conditions.length ? sql`where ${sql.join(conditions, sql` and `)}` : sql``;
  const by = sql.join(order.map((col) => sql.identifier(col)), sql`, `);
  const found = await rowsOf<{ doc: Record<string, unknown> }>(
    sql`select to_jsonb(r) as doc from (select ${select} from ${sql.identifier(source.table)} ${filter} order by ${by} limit ${sql.raw(String(read.limit))}) r`,
  ).catch((error: unknown) => {
    // 형식이 맞지 않는 값(예: uuid 칸에 다른 글자)은 잘못된 요청이다
    if (pgCode(error).startsWith("22")) throw new AxReadInvalid("invalid_value");
    throw error;
  });
  const page = pageOf(source, settled, found, read.limit);
  if (page.rows.length > 0 || read.where) {
    await logRead({
      outcome: "ok",
      tableName: source.name,
      columnNames: wanted.map((column) => column.name),
      filterColumns: read.where ? Object.keys(read.where).sort() : null,
      rowCount: page.rows.length,
    });
  }
  return page;
}

/** 보관 기간(2년)이 지난 접근 기록을 지운다 (cron) */
export async function pruneAxReadLog() {
  const gone = await db
    .delete(axReadLog)
    .where(lt(axReadLog.createdAt, sql`now() - make_interval(days => ${AX_LOG_RETENTION_DAYS})`))
    .returning({ id: axReadLog.id });
  return gone.length;
}
