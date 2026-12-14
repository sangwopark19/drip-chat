import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import * as schema from "@/db/schema";
import { axReadLog, characters, chatRooms, likes, messages, notices, orders, user } from "@/db/schema";
import { GET, POST } from "@/app/api/internal/ax/data/route";
import { AxReadInvalid, axCatalog, axRead, axTables, parseAxRead, pruneAxReadLog, type AxPage } from "./read";
import { AX_EXPORT, AX_SECRET_COLUMN, AX_WITHHELD } from "./tables";

/*
 * AX 읽기 길 테스트. 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.AX_SYNC_PERSONAL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const configs = Object.values(schema).flatMap((value) => (is(value, PgTable) ? [getTableConfig(value)] : []));
const past = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const read = (table: string, patch: Record<string, unknown> = {}) => axRead({ ...parseAxRead({ table, ...patch })!, table });

async function newUser() {
  const id = `u_${nanoid(10)}`;
  await db.insert(user).values({ id, name: "이용자", email: `${id}@t.io`, createdAt: past(600), updatedAt: past(600) });
  return id;
}

async function newRoom(userId: string) {
  const [character] = await db
    .insert(characters)
    .values({ creatorId: userId, name: `캐릭터${nanoid(4)}`, systemPrompt: "비밀 설정", createdAt: past(600), updatedAt: past(600) })
    .returning({ id: characters.id });
  const [room] = await db.insert(chatRooms).values({ userId, characterId: character.id, createdAt: past(600), updatedAt: past(600) }).returning({ id: chatRooms.id });
  return { roomId: room.id, characterId: character.id };
}

/** next를 after로 넘겨 끝까지 읽는다 */
async function readAll(table: string, patch: Record<string, unknown> = {}) {
  const rows: Record<string, unknown>[] = [];
  let page: AxPage | null = null;
  let turns = 0;
  do {
    page = await read(table, { ...patch, after: page?.next ?? null });
    rows.push(...page.rows);
    assert.ok(++turns < 50, "이어 읽기가 끝나지 않는다");
  } while (page.next);
  return rows;
}

describe("허용 목록", () => {
  test("모든 표가 내보내기나 보류 중 한 곳에만 있다", () => {
    const names = configs.map((c) => c.name);
    const unlisted = names.filter((n) => !(n in AX_EXPORT) && !(n in AX_WITHHELD));
    assert.deepEqual(unlisted, [], `lib/ax-export/tables.ts에 적지 않은 표: ${unlisted.join(", ")}`);
    assert.deepEqual(names.filter((n) => n in AX_EXPORT && n in AX_WITHHELD), []);
    assert.deepEqual([...Object.keys(AX_EXPORT), ...Object.keys(AX_WITHHELD)].filter((n) => !names.includes(n)), []);
  });

  test("규칙에 적은 칸이 스키마에 있다", () => {
    for (const config of configs) {
      const rule = AX_EXPORT[config.name];
      if (!rule) continue;
      const columns = config.columns.map((c) => c.name);
      const missing = [...rule.columns, ...(rule.personal ?? [])].filter((c) => !columns.includes(c));
      assert.deepEqual(missing, [], `${config.name}에 없는 칸: ${missing.join(", ")}`);
      assert.deepEqual(Object.keys(rule.derive ?? {}).filter((c) => columns.includes(c)), []);
    }
  });

  test("내보내기로 적은 표는 모두 기본 키와 함께 나간다", () => {
    assert.deepEqual(axTables(true).map((t) => t.name), Object.keys(AX_EXPORT).map((n) => `public.${n}`).sort());
    for (const table of axTables(true)) assert.ok(table.key.length > 0 && table.key.every((k) => table.columns.some((c) => c.name === k)));
  });

  test("비밀 칸과 허용하지 않은 칸은 어떤 설정에서도 나가지 않는다", () => {
    for (const table of axTables(true)) {
      const rule = AX_EXPORT[table.name.slice("public.".length)];
      const allowed = new Set([...rule.columns, ...(rule.personal ?? []), ...Object.keys(rule.derive ?? {})]);
      const leaked = table.columns.filter((c) => AX_SECRET_COLUMN.test(c.name) || !allowed.has(c.name));
      assert.deepEqual(leaked, [], `${table.name}`);
    }
    const names = (table: string) => axTables(true).find((t) => t.name === table)!.columns.map((c) => c.name);
    assert.ok(!names("public.orders").includes("payment_key"));
    assert.ok(!names("public.billing_cards").includes("bill_key"));
    assert.ok(!names("public.user").includes("identity_hash"));
    assert.ok(!names("public.messages").includes("content"));
  });

  test("작품 설정·비공개 에셋·합성 토큰·이름이 들어간 거래 설명과 관리자 기록은 항상 제외한다", () => {
    const blocked: Record<string, string[]> = {
      characters: ["ai_summary", "cast", "images", "intro_design", "system_prompt", "keyword_books"],
      messages: ["tts_job", "content", "variants", "audio", "meta"],
      chat_rooms: ["user_note", "memory_book", "unlocked_images"],
      point_transactions: ["description"],
      star_transactions: ["description"],
      admin_actions: ["action", "note", "target_id"],
      ai_usage: ["note"],
      order_refunds: ["reason", "result", "lots"],
    };
    for (const table of axTables(true)) {
      const hidden = blocked[table.name.slice("public.".length)] ?? [];
      assert.deepEqual(table.columns.filter((column) => hidden.includes(column.name)), [], table.name);
    }
  });

  test("개인정보 칸은 켰을 때만 나간다", () => {
    const columns = (personal: boolean) => axTables(personal).find((t) => t.name === "public.user")!.columns.map((c) => c.name);
    assert.ok(!columns(false).includes("email") && !columns(false).includes("name") && !columns(false).includes("birth_date"));
    assert.ok(columns(true).includes("email") && columns(true).includes("name"));
    assert.ok(columns(false).includes("id") && columns(false).includes("signup_ref"));
  });

  test("바뀐 시각 칸은 updated_at, 없으면 created_at, 둘 다 없으면 없다", () => {
    const cursor = (table: string) => axTables().find((t) => t.name === table)!.cursor;
    assert.equal(cursor("public.orders"), "updated_at");
    assert.equal(cursor("public.messages"), "created_at");
    assert.equal(cursor("public.categories"), null);
  });
});

describe("읽기", () => {
  test("표 목록에 기본 키·칸·형식이 온다", async () => {
    const { tables } = await axCatalog();
    const table = tables.find((t) => t.name === "public.messages")!;
    assert.deepEqual(table.key, ["id"]);
    assert.ok(table.columns.some((c) => c.name === "char_count" && c.type === "integer"));
    assert.ok(!tables.some((t) => t.name === "public.session" || t.name === "public.ax_read_log"));
  });

  test("대화는 본문 없이 뼈대와 글자 수만 나간다", async () => {
    const { roomId } = await newRoom(await newUser());
    await db.insert(messages).values({ id: nanoid(), roomId, role: "user", content: "안녕하세요", createdAt: past(30) });
    const rows = await readAll("public.messages", { where: { room_id: [roomId] } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].char_count, 5);
    assert.equal(rows[0].role, "user");
    assert.ok(!("content" in rows[0]) && !("variants" in rows[0]));
  });

  test("작품의 프롬프트는 나가지 않는다", async () => {
    const { characterId } = await newRoom(await newUser());
    const [row] = await readAll("public.characters", { where: { id: [characterId] } });
    assert.ok(row.name && !("system_prompt" in row) && !("scenarios" in row));
  });

  test("next를 넘겨 겹치지 않고 끝까지 읽는다", async () => {
    const { roomId } = await newRoom(await newUser());
    const same = past(20);
    const ids = Array.from({ length: 7 }, () => nanoid());
    await db.insert(messages).values(ids.map((id, i) => ({ id, roomId, role: "user", content: "가", createdAt: i < 4 ? same : past(10) })));
    const rows = (await readAll("public.messages", { limit: 2 })).filter((r) => r.room_id === roomId);
    assert.deepEqual(rows.map((r) => r.id).sort(), [...ids].sort());
    assert.equal(new Set(rows.map((r) => r.id)).size, 7);
  });

  test("한 응답은 다음 위치까지 포함해 2MiB 안에 들고, 잘린 행을 다음 쪽에서 빠짐없이 준다", async () => {
    const body = "가".repeat(360_000);
    await db.insert(notices).values(["첫 공지", "둘째 공지"].map((title) => ({ title, body, updatedAt: past(10) })));
    const first = await read("public.notices");
    assert.ok(Buffer.byteLength(JSON.stringify(first)) <= 2 * 1024 * 1024);
    assert.equal(first.rows.length, 1);
    assert.ok(first.next);
    const second = await read("public.notices", { after: first.next });
    assert.equal(second.rows.length, 1);
    assert.notEqual(first.rows[0].id, second.rows[0].id);
    assert.equal(second.rows[0].body, body);
    assert.equal(second.next, null);
  });

  test("묶음 기본 키 표도 이어 읽는다", async () => {
    const userId = await newUser();
    const made = await Promise.all([1, 2, 3].map(() => newRoom(userId)));
    await db.insert(likes).values(made.map((m) => ({ userId, characterId: m.characterId, createdAt: past(15) })));
    const rows = (await readAll("public.likes", { limit: 1 })).filter((r) => r.user_id === userId);
    assert.equal(rows.length, 3);
  });

  test("고른 칸만 오고 순서 칸은 늘 함께 온다", async () => {
    const page = await read("public.user", { columns: ["role"], limit: 1 });
    assert.deepEqual(Object.keys(page.rows[0]).sort(), ["id", "role", "updated_at"]);
  });

  test("방금 쓴 줄은 이어 읽기에서 잠시 숨기고 전수 대사에서는 준다", async () => {
    const id = `ord_${nanoid(8)}`;
    await db.insert(orders).values({ id, kind: "charge", productId: "p", orderName: "충전", amount: 1000, status: "paid", provider: "toss" });
    const settled = await readAll("public.orders");
    const all = await readAll("public.orders", { settled: false });
    assert.ok(!settled.some((r) => r.id === id));
    assert.ok(all.some((r) => r.id === id));
    assert.ok(!("payment_key" in all[0]));
    assert.ok((await read("public.orders")).settled_before);
    assert.equal((await read("public.orders", { settled: false })).settled_before, null);
  });

  test("잘못된 요청은 거절한다", async () => {
    await assert.rejects(read("public.user", { columns: ["email"] }), AxReadInvalid);
    await assert.rejects(read("public.messages", { columns: ["tts_job"] }), AxReadInvalid);
    await assert.rejects(read("public.session"), AxReadInvalid);
    await assert.rejects(read("public.nope"), AxReadInvalid);
    await assert.rejects(read("public.user", { where: { email: ["a@b.c"] } }), AxReadInvalid);
    await assert.rejects(read("public.messages", { where: { char_count: [1] } }), AxReadInvalid);
    await assert.rejects(read("public.characters", { where: { id: ["uuid 아님"] } }), AxReadInvalid);
    await assert.rejects(read("public.orders", { after: { at: null, key: {} } }), AxReadInvalid);
    assert.equal(parseAxRead({ table: "public.user; drop" }), null);
    assert.equal(parseAxRead({ table: "auth.users" }), null);
    assert.equal(parseAxRead({ table: "public.user", columns: ['id"'] }), null);
    assert.equal(parseAxRead({ table: "public.user", limit: 5000 }), null);
  });

  test("줄이 나간 읽기는 이름과 줄 수만 기록하고, 2년 지난 기록은 지운다", async () => {
    const userId = await newUser();
    await db.delete(axReadLog);
    await read("public.user", { where: { id: [userId] }, columns: ["role"] });
    const [log] = await db.select().from(axReadLog);
    assert.equal(log.tableName, "public.user");
    assert.deepEqual(log.columnNames?.toSorted(), ["id", "role", "updated_at"]);
    assert.deepEqual(log.filterColumns, ["id"]);
    assert.equal(log.rowCount, 1);
    assert.ok(!JSON.stringify(log).includes(userId));
    await db.insert(axReadLog).values({ outcome: "ok", createdAt: new Date(Date.now() - 800 * 86_400_000) });
    assert.equal(await pruneAxReadLog(), 1);
  });
});

describe("라우트", () => {
  const url = "https://areun.ai/api/internal/ax/data";
  const secret = "ax-test-secret-0123456789";
  const call = (body: unknown, token: string | null = secret) =>
    POST(new Request(url, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }));

  test("비밀 값이 없거나 틀리면 닫혀 있다", async () => {
    delete process.env.AX_SYNC_SECRET;
    assert.equal((await call({})).status, 401);
    process.env.AX_SYNC_SECRET = "short";
    assert.equal((await call({}, "short")).status, 401);
    process.env.AX_SYNC_SECRET = secret;
    assert.equal((await call({}, null)).status, 401);
    assert.equal((await call({}, `${secret}x`)).status, 401);
  });

  test("표 목록과 줄을 준다", async () => {
    process.env.AX_SYNC_SECRET = secret;
    const catalog = await call({});
    assert.equal(catalog.status, 200);
    assert.equal(catalog.headers.get("cache-control"), "no-store");
    assert.ok(((await catalog.json()) as { tables: unknown[] }).tables.length > 40);
    const page = (await (await call({ table: "public.user", limit: 1 })).json()) as AxPage;
    assert.equal(page.table, "public.user");
    assert.ok(Array.isArray(page.rows) && Array.isArray(page.key) && page.next !== undefined);
  });

  test("잘못된 요청은 400, 주소에 값을 실은 GET은 받지 않는다", async () => {
    process.env.AX_SYNC_SECRET = secret;
    assert.equal((await call({ table: "public.session" })).status, 400);
    assert.equal((await call({ table: 3 })).status, 400);
    const get = (query: string) => GET(new Request(`${url}${query}`, { headers: { authorization: `Bearer ${secret}` } }));
    assert.equal((await get("?table=public.categories")).status, 200);
    assert.equal((await get("?table=public.user&where=x")).status, 400);
  });
});
