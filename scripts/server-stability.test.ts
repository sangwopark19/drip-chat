import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { createPostgresDb, databaseErrorKind } from "../src/db/postgres";

// 기존 DB나 환경 변수의 주소를 사용하지 않는다. 새 클러스터는 전용 소켓으로만 열고
// 루프백 중계기에서 실제 PostgreSQL의 응답 유실과 연결 단절을 재현한다.
test("격리 PostgreSQL의 포화·연결 단절·응답 유실과 복구", { timeout: 20_000 }, async (t) => {
  mkdirSync(".data", { recursive: true });
  const dir = mkdtempSync(".data/stability-");
  const pg = (bin: string, ...args: string[]) => execFileSync(bin, ["-D", dir, ...args], { stdio: "pipe" });
  let started = false;
  t.after(() => {
    if (started) pg("pg_ctl", "-m", "fast", "-w", "stop");
    rmSync(dir, { recursive: true, force: true });
  });
  pg("initdb", "-U", "fixture", "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8");
  pg("pg_ctl", "-l", `${dir}/log`, "-o", "-k . -p 5432 -c listen_addresses='' -c unix_socket_permissions=0700", "-w", "start");
  started = true;

  let fault: "drop" | "close" | undefined;
  const sockets = new Set<Socket>();
  const server = createServer((app) => {
    const db = connect(`${dir}/.s.PGSQL.5432`);
    sockets.add(app);
    app.on("close", () => { sockets.delete(app); db.destroy(); });
    app.on("error", () => app.destroy());
    db.on("error", () => app.destroy());
    db.on("end", () => app.end());
    app.pipe(db);
    let silent = false;
    db.on("data", (data) => {
      if (silent) return;
      const action = fault;
      fault = undefined;
      if (action === "drop") silent = true;
      else if (action === "close") app.destroy();
      else app.write(data);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const url = `postgresql://fixture@127.0.0.1:${address.port}/postgres?sslmode=disable`;
  const { db, pool } = createPostgresDb(url, { max: 2, idleTimeoutMillis: 200, connectionTimeoutMillis: 300, query_timeout: 400 });
  t.after(async () => {
    server.close();
    for (const socket of sockets) socket.destroy();
    await pool.end();
  });
  const balance = async () => (await db.execute<{ n: number }>(sql`select n from ledger`)).rows[0].n;
  const add = sql`update ledger set n = n + 1`;
  const timedOut = (err: unknown) => databaseErrorKind(err) === "query_timeout";
  await db.execute(sql`create table ledger(n int); insert into ledger values(0)`);

  await t.test("Vercel 후속 대기는 본문 완료를 막지 않고 유휴 연결이 닫힌 뒤 끝난다", async () => {
    const key = Symbol.for("@vercel/request-context");
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    const waits: Promise<unknown>[] = [];
    const oldRegion = process.env.VERCEL_REGION;
    const oldUrl = process.env.VERCEL_URL;
    try {
      process.env.VERCEL_REGION = "local";
      process.env.VERCEL_URL = "example.invalid";
      Object.defineProperty(globalThis, key, {
        configurable: true, value: { get: () => ({ waitUntil: (p: Promise<unknown>) => waits.push(p) }) },
      });
      assert.equal(await balance(), 0);
      assert.equal(await balance(), 0);
      assert.equal(pool.idleCount, 1);
      assert.equal(waits.length, 2);
      await Promise.all(waits);
      assert.equal(pool.totalCount, 0);
    } finally {
      if (saved) Object.defineProperty(globalThis, key, saved);
      else Reflect.deleteProperty(globalThis, key);
      if (oldRegion === undefined) delete process.env.VERCEL_REGION;
      else process.env.VERCEL_REGION = oldRegion;
      if (oldUrl === undefined) delete process.env.VERCEL_URL;
      else process.env.VERCEL_URL = oldUrl;
    }
  });

  await t.test("동시 100건, 트랜잭션 50건 중 10건 롤백, 연결 상한·반납과 잔액", async () => {
    let peak = 0;
    pool.on("acquire", () => { peak = Math.max(peak, pool.totalCount); });
    const results = await Promise.allSettled(Array.from({ length: 100 }, (_, i) =>
      i % 2 ? db.execute(sql`select 1`) : db.transaction(async (tx) => {
        await tx.execute(add);
        if (i % 10 === 0) throw new Error("rollback");
      })
    ));
    assert.equal(results.filter(r => r.status === "rejected" && r.reason.message === "rollback").length, 10);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 90);
    assert.equal(await balance(), 40);
    assert.equal(peak, 2);
    assert.equal(pool.waitingCount, 0);
    assert.equal(pool.totalCount, pool.idleCount);
  });

  await t.test("풀 대기 만료 후 늦은 쓰기와 트랜잭션 콜백이 실행되지 않는다", async () => {
    const held = await Promise.all([pool.connect(), pool.connect()]);
    let called = false;
    try {
      await Promise.all([
        assert.rejects(db.execute(add), e => databaseErrorKind(e) === "connect_timeout"),
        assert.rejects(db.transaction(async () => { called = true; }), e => databaseErrorKind(e) === "connect_timeout"),
      ]);
      assert.equal(pool.waitingCount, 0);
    } finally {
      for (const client of held) client.release();
    }
    assert.equal(await balance(), 40);
    assert.equal(called, false);
  });

  await t.test("트랜잭션 중 단절·실패·응답 유실과 BEGIN 유실 후 연결이 남지 않는다", async () => {
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(add);
      fault = "close";
      await tx.execute(sql`select 1`);
    }));
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(add);
      await tx.execute(sql`select 1 / 0`).catch(() => {});
    }));
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(add);
      fault = "drop";
      await tx.execute(sql`select 1`);
    }), timedOut);
    assert.equal(await balance(), 40);
    fault = "drop";
    await assert.rejects(db.transaction(async tx => tx.execute(add)), timedOut);
    assert.equal(await balance(), 40);
    assert.equal(pool.totalCount, pool.idleCount);
  });

  await t.test("행 잠금 대기가 끊겨도 원래 트랜잭션과 다음 요청은 정상이다", async () => {
    await db.transaction(async tx => {
      await tx.execute(sql`select * from ledger for update`);
      await assert.rejects(db.transaction(async blocked => blocked.execute(add)), timedOut);
      assert.equal((await tx.execute<{ n: number }>(sql`select n from ledger`)).rows[0].n, 40);
    });
    assert.equal(await balance(), 40);
  });

  await t.test("두 연결이 모두 멈춰도 복구된다. COMMIT 응답 유실은 실패를 알리고 자동 재실행하지 않는다", async () => {
    await Promise.all([pool.connect(), pool.connect()]).then(cs => cs.forEach(c => c.release()));
    await Promise.all([0, 1].map(() => assert.rejects(db.execute(sql`select pg_sleep(0.65)`), timedOut)));
    assert.equal(pool.totalCount, 0);
    assert.equal(await balance(), 40);
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(add);
      fault = "drop";
    }), timedOut);
    assert.equal(await balance(), 41);
    await sleep(350);
    assert.equal(pool.totalCount, 0);
    assert.equal(pool.waitingCount, 0);
    assert.equal(sockets.size, 0);
  });
});
