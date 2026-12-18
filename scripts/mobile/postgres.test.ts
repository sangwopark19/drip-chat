import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { closeDb, db } from "@/db";
import { chatGenerations, chatRooms, messages, mobileControls, mobileInstalls, mobileSessions, pushDevices } from "@/db/schema";
import { finishGeneration, recoverChatCharges, reserveChatCharge } from "@/lib/chat/charge-recovery";
import { getConsents, setConsent } from "@/lib/mobile/auth/consent";
import { reserveCall, settleCall } from "@/lib/mobile/budget";
import { dispatchLocal, enqueueAd } from "@/lib/mobile/push";

// pnpm exec tsx --conditions=react-server --test scripts/mobile/postgres.test.ts
// 항상 방금 만든 로컬 컨테이너 하나만 사용한다. CLI에 연결 주소나 암호를 전달하지 않는다.
for (const key of Object.keys(process.env)) {
  if (/^(DATABASE_|PG|POSTGRES_|VERCEL|MOBILE_|SUPABASE_)/.test(key)) delete process.env[key];
}

function docker(args: string[], env = process.env) {
  return execFileSync("docker", args, { encoding: "utf8", stdio: "pipe", timeout: 15_000, env }).trim();
}

async function until(condition: () => Promise<boolean>, label: string) {
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await sleep(30);
  }
  throw new Error(label);
}

type Stamp = { idx: number; tag: string; when: number };
async function upgrade(observer: Client) {
  const driver = drizzle(observer);
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: Stamp[] };
  const old = journal.entries.filter((e) => e.idx <= 41);
  assert.equal(old.at(-1)?.tag, "0041_chat_charge_recovery");
  async function migrateThrough(entries: Stamp[]) {
    const dir = mkdtempSync(join(tmpdir(), "areun-pg17-"));
    try {
      mkdirSync(join(dir, "meta"));
      writeFileSync(join(dir, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
      for (const { tag } of entries) copyFileSync(`drizzle/${tag}.sql`, join(dir, tag + ".sql"));
      await migrate(driver, { migrationsFolder: dir });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  await migrateThrough(old);
  // 구버전에는 앱 판정 행이 없다. 웹에 저장한 원본과 유료 잔액을 그대로 보존해야 한다.
  await observer.query(`
    insert into "user"(id,name,email,points) values ('a','독자','a@example.invalid',1000),('c','제작자','c@example.invalid',0);
    insert into point_lots(user_id,kind,source,amount,remaining,expires_at) values ('a','paid','charge',1000,1000,now()+interval '1 year');
    insert into point_transactions(user_id,type,amount,balance_after) values ('a','charge',1000,1000);
    insert into characters(creator_id,name,status) values ('c','책방','published');
    insert into chat_rooms(user_id,character_id,memory_book) select 'a', id, '기억' from characters where creator_id='c';
    insert into messages(id,room_id,role,content) select 'legacy', id, 'assistant', '예전 대화' from chat_rooms where user_id='a';
    -- 0041에서 승인된 선차감은 0044의 lot_entries에 보류 행이 없다.
    update "user" set points=940 where id='a';
    update point_lots set remaining=940 where user_id='a';
    insert into chat_generations(id,room_id,message_id,kind,charge_id,created_at)
      select 'legacy-pending', id, 'legacy-answer', 'submit', gen_random_uuid(), now()-interval '331 seconds'
      from chat_rooms where user_id='a';
    insert into point_transactions(id,user_id,type,amount,balance_after,character_id,chat_charge_id,chat_charged_at,created_at)
      select g.charge_id, 'a', 'chat', -60, 940, r.character_id, g.charge_id, g.created_at, g.created_at
      from chat_generations g join chat_rooms r on g.room_id=r.id where g.id='legacy-pending';
    insert into chat_charge_reservations(transaction_id,spent)
      select g.charge_id, jsonb_build_object('balance',940,'paid',60,'bonus',0,
        'lots',jsonb_build_array(jsonb_build_object('id',l.id,'kind',l.kind,'take',60)))
      from chat_generations g cross join point_lots l where g.id='legacy-pending' and l.user_id='a';
  `);
  const read = async () =>
    (
      await observer.query(`select r.id, r.character_id, r.memory_book, m.id as message_id,
    m.content, u.points, l.remaining, l.expires_at from chat_rooms r join messages m on m.room_id=r.id
    join "user" u on u.id=r.user_id join point_lots l on l.user_id=u.id where m.id='legacy'`)
    ).rows;
  const before = await read();
  assert.equal(before.length, 1);
  const change = journal.entries.findIndex((entry) => entry.tag.endsWith("_store_legacy_fan_award"));
  assert.ok(change > old.length);
  await migrateThrough(journal.entries.slice(0, change));
  const pendingStoreOrder = async (id: string) => {
    await observer.query(`insert into orders(id,user_id,kind,product_id,order_name,amount,provider)
      values ($1,'a','charge','drip-1000','합성 대기 주문',1300,'apple')`, [id]);
    await observer.query(`insert into store_orders(order_id,command_id,store,app,realm,binding,sku,version,won,paid,bonus,duration_seconds)
      values ($1,gen_random_uuid(),'apple','ai.areun.mobile','prod',gen_random_uuid(),'crown.1000.v1',1,1300,1000,0,0)`, [id]);
  };
  await pendingStoreOrder("ord_before");
  for (let run = 0; run < 2; run++) {
    await migrate(driver, { migrationsFolder: "./drizzle" });
    if (run === 0) await pendingStoreOrder("ord_after");
    const policies = await observer.query("select order_id, legacy_fan_award from store_orders order by order_id");
    assert.deepEqual(policies.rows, [
      { order_id: "ord_after", legacy_fan_award: false },
      { order_id: "ord_before", legacy_fan_award: true },
    ]);
    assert.deepEqual(await read(), before);
    const { rows } = await observer.query(
      "select created_at::text as stamp, hash from drizzle.__drizzle_migrations order by id",
    );
    assert.deepEqual(
      rows,
      journal.entries.map(({ tag, when }) => ({
        stamp: String(when),
        hash: createHash("sha256")
          .update(readFileSync(`drizzle/${tag}.sql`))
          .digest("hex"),
      })),
    );
  }
  const tables = await observer.query("select tablename from pg_tables where schemaname='public' and not rowsecurity");
  assert.deepEqual(tables.rows, []);
  assert.equal((await observer.query("select count(*)::int n from room_classifications")).rows[0].n, 0);
  const total = (await observer.query("select count(*)::int n from pg_tables where schemaname='public'")).rows[0].n;
  assert.ok(total > 0);
  console.log(`PG17 · 0041 → ${journal.entries.at(-1)?.tag} · 저널 ${journal.entries.length}건 · public RLS ${total}개`);
  return before[0].character_id as string;
}

// 관찰 연결로 선점 행을 잠근다. 첫 요청과 두 번째 요청의 서로 다른 backend PID가
// 실제 잠금 대기 상태에 들어온 것을 확인한 후에만 잠금을 푼다.
async function contend<A, B>(observer: Client, lock: string, first: () => Promise<A>, second: () => Promise<B>) {
  await observer.query("begin");
  const waiting = (count: number) =>
    until(async () => {
      await observer.query("select pg_stat_clear_snapshot()");
      const result = await observer.query(`select distinct pid from pg_stat_activity
      where datname=current_database() and pid<>pg_backend_pid() and cardinality(pg_blocking_pids(pid))>0`);
      return result.rowCount === count;
    }, "두 연결의 행 잠금 대기를 관찰하지 못했습니다.");
  try {
    await observer.query(lock);
    const a = first();
    void a.catch(() => undefined);
    await waiting(1);
    const b = second();
    void b.catch(() => undefined);
    await waiting(2);
    return [a, b] as const;
  } finally {
    await observer.query("rollback");
  }
}

const walletLock = `select id from "user" where id='a' for update`;
async function generation(characterId: string) {
  const [room] = await db.insert(chatRooms).values({ userId: "a", characterId }).returning({ id: chatRooms.id });
  const generationId = "g-" + randomUUID();
  const messageId = randomUUID();
  await db.insert(chatGenerations).values({ id: generationId, roomId: room.id, messageId, kind: "submit" });
  return { userId: "a", characterId, roomId: room.id, generationId, messageId, total: 60, bonusOnly: false, label: "대화" };
}

type Charge = Awaited<ReturnType<typeof reserveChatCharge>> & { messageId: string };
function finish(charge: Charge) {
  return finishGeneration(charge, { status: "done", text: "완료" }, async (tx, prepaid) => {
    assert.equal(prepaid.total, 60);
    await tx
      .insert(messages)
      .values({ id: charge.messageId, roomId: charge.roomId, role: "assistant", content: "완료", cost: 60, paidCost: 60 });
  });
}

async function reconcile(observer: Client, charge: Charge, saved: boolean, balance: number) {
  const { rows } = await observer.query(
    `select g.status, g.refunded,
    (select count(*)::int from messages where room_id=g.room_id) as replies,
    (select count(*)::int from chat_room_events where room_id=g.room_id and type='generation_end') as events,
    (select count(*)::int from chat_charge_reservations) as pending,
    (select sum(amount)::int from point_transactions where chat_charge_id=g.charge_id) as net,
    (select sum(held_delta)::int from lot_entries where charge=g.charge_id) as held,
    (select sum(usage_delta)::int from lot_entries where charge=g.charge_id) as used,
    (select points from "user" where id='a') as wallet,
    (select sum(remaining)::int from point_lots where user_id='a') as lots
    from chat_generations g where g.id=$1`,
    [charge.generationId],
  );
  assert.deepEqual(rows, [
    {
      status: saved ? "done" : "failed",
      refunded: !saved,
      replies: saved ? 1 : 0,
      events: 1,
      pending: 0,
      net: saved ? -60 : 0,
      held: 0,
      used: saved ? 60 : 0,
      wallet: balance,
      lots: balance,
    },
  ]);
}

test("모바일 호환 이행과 두 연결의 경합 · Docker Postgres 17", { timeout: 90_000 }, async (t) => {
  const endpoint = process.env.DOCKER_HOST || docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  assert.match(endpoint, /^unix:\/\//, "로컬 Docker에서만 실행합니다.");
  const password = randomBytes(32).toString("hex");
  const container = docker(
    [
      "run",
      "--rm",
      "--detach",
      "--pull=never",
      "--publish",
      "127.0.0.1::5432",
      "--tmpfs",
      "/var/lib/postgresql/data:rw,nosuid,size=384m",
      "--env",
      "POSTGRES_PASSWORD",
      "--env",
      "POSTGRES_DB=mobile_test",
      "postgres:17",
    ],
    { ...process.env, POSTGRES_PASSWORD: password },
  );
  assert.match(container, /^[a-f0-9]{64}$/);
  const sockets = new Set<Socket>();
  const resources: { observer?: Client } = {};
  let dropCommit = false;
  const forwarder = createServer();
  t.after(async () => {
    try {
      forwarder.close();
      for (const socket of sockets) socket.destroy();
      await closeDb();
      await resources.observer?.end();
    } finally {
      docker(["rm", "--force", container]);
    }
  });
  const binding = docker(["port", container, "5432/tcp"]);
  assert.match(binding, /^127\.0\.0\.1:\d+$/);
  const port = Number(binding.split(":")[1]);
  await until(async () => {
    try {
      docker(["exec", container, "pg_isready", "-h", "127.0.0.1", "-d", "mobile_test", "-U", "postgres"]);
      return true;
    } catch {
      return false;
    }
  }, "Postgres 초기화 시간 초과");
  const direct = new Client({ host: "127.0.0.1", port, database: "mobile_test", user: "postgres", password, ssl: false });
  resources.observer = direct;
  await direct.connect();
  assert.equal((await direct.query("select current_setting('server_version_num')::int/10000 as major")).rows[0].major, 17);
  const characterId = await upgrade(direct);

  // scripts/server-stability.test.ts와 같은 루프백 중계 방식이다. 서버가 COMMIT을 완료한
  // 응답만 한 번 차단한다. 송신 이전 오류와 구별하기 위해 원장 상태는 별도 연결에서 확인한다.
  const committed = Buffer.from("C\x00\x00\x00\x0bCOMMIT\x00", "ascii");
  forwarder.on("connection", (app) => {
    const server = connect(port, "127.0.0.1");
    sockets.add(app);
    app.on("close", () => {
      sockets.delete(app);
      server.destroy();
    });
    app.on("error", () => app.destroy());
    server.on("error", () => app.destroy());
    server.on("end", () => app.end());
    app.pipe(server);
    server.on("data", (bytes) => {
      if (dropCommit && bytes.includes(committed)) {
        dropCommit = false;
        app.destroy();
      } else app.write(bytes);
    });
  });
  forwarder.listen(0, "127.0.0.1");
  await once(forwarder, "listening");
  const address = forwarder.address();
  assert.ok(address && typeof address === "object");
  process.env.DATABASE_URL = `postgresql://postgres:${password}@127.0.0.1:${address.port}/mobile_test?sslmode=disable`;
  process.env.DATABASE_POOL_MAX = "2";

  await t.test("V09 · 0041 미결 예약 실패 복구는 지갑만 한 번 돌려주고 새 원장에 음수 보류를 만들지 않는다", async () => {
    assert.equal(await recoverChatCharges({ userId: "a" }), 1);
    assert.equal(await recoverChatCharges({ userId: "a" }), 0);
    const { rows } = await direct.query(`select g.refunded,
      (select points from "user" where id='a') as wallet,
      (select remaining from point_lots where user_id='a') as remaining,
      (select sum(amount)::int from point_transactions where chat_charge_id=g.charge_id) as net,
      (select count(*)::int from lot_entries where charge=g.charge_id) as entries
      from chat_generations g where g.id='legacy-pending'`);
    assert.deepEqual(rows, [{ refunded: true, wallet: 1000, remaining: 1000, net: 0, entries: 0 }]);
  });

  let balance = 1000;
  for (const saveFirst of [true, false]) {
    await t.test("V09 중복 선차감과 330초 경과 후 " + (saveFirst ? "저장 우선" : "회수 우선"), async () => {
      const input = await generation(characterId);
      const [one, two] = await contend(
        direct,
        walletLock,
        () => reserveChatCharge(input),
        () => reserveChatCharge(input),
      );
      const charge = { ...(await one), messageId: input.messageId };
      await assert.rejects(two, /이미 끝났거나 차감된/);
      await db
        .update(chatGenerations)
        .set({ createdAt: sql`now() - interval '331 seconds'` })
        .where(eq(chatGenerations.id, charge.generationId));
      const save = () => finish(charge);
      const recover = () => recoverChatCharges({ roomId: charge.roomId });
      const [result, recovery] = saveFirst
        ? await contend(direct, walletLock, save, recover)
        : await contend(direct, walletLock, recover, save).then(([refund, saved]) => [saved, refund] as const);
      if (saveFirst) balance -= 60;
      assert.equal(Boolean(await result), saveFirst);
      assert.equal(await recovery, saveFirst ? 0 : 1);
      assert.equal(await finish(charge), null);
      await reconcile(direct, charge, saveFirst, balance);
    });
  }

  await t.test("V09 COMMIT 응답 유실 뒤 늦은 실패와 재시도에도 저장과 차감은 하나", async () => {
    const input = await generation(characterId);
    const charge = { ...(await reserveChatCharge(input)), messageId: input.messageId };
    dropCommit = true;
    await assert.rejects(finish(charge));
    assert.equal(dropCommit, false);
    assert.equal(await finishGeneration(charge, { status: "failed", text: "" }), null);
    assert.equal(await finish(charge), null);
    assert.equal(await recoverChatCharges(), 0);
    balance -= 60;
    await reconcile(direct, charge, true, balance);
  });

  await t.test("V14 두 연결이 80% 예산을 동시에 선점하면 한 건만 허용", async () => {
    const now = new Date("2027-01-31T14:59:59Z");
    await direct.query(`insert into ai_budgets(pool,month,limit_micro) values ('trial','2027-01-01',100)`);
    const request = (key: string) => reserveCall({ key, pool: "trial", kind: "image", generation: key, upper: 80 }, now);
    const pair = await contend(
      direct,
      "select * from ai_budgets where pool='trial' for update",
      () => request("first"),
      () => request("second"),
    );
    assert.deepEqual(await Promise.all(pair), [true, false]);
    const state = async () =>
      (
        await direct.query(`select reserved_micro::int as held, used_micro::int as used, warned,
      (select count(*)::int from ai_calls) as calls from ai_budgets where pool='trial'`)
      ).rows[0];
    assert.deepEqual(await state(), { held: 80, used: 0, warned: true, calls: 1 });
    assert.equal(await settleCall("first", 72), true);
    assert.equal(await settleCall("first", 72), false);
    assert.deepEqual(await state(), { held: 0, used: 72, warned: true, calls: 1 });
  });

  await t.test("V22 두 기기·동시 캠페인은 최근 기기 하나로만 보내고 KST 하루 1회·168시간 2회를 지킨다", async () => {
    // 외부 공급자를 사용하지 않는다. 발송 결과는 합성 회원의 DB 모의 수신함에서만 확인한다.
    process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
    const userId = "a";
    const start = Date.parse("2027-03-01T10:00:00+09:00");
    const when = (days: number, ms = 0) => new Date(start + days * 86_400_000 + ms);
    const ad = (await getConsents(db, userId)).find((entry) => entry.topic === "ad");
    assert.ok(ad);
    assert.ok(await setConsent(db, userId, "ad", { manifestHash: ad.manifestHash, action: "allow", rev: ad.rev }, "native"));

    const register = async (platform: "ios" | "android", seen: Date) => {
      const install = randomUUID();
      const family = randomUUID();
      await db.insert(mobileControls).values({ platform, ads: true });
      await db.insert(mobileInstalls).values({ id: install, platform, realm: "dev", proofHash: randomUUID() });
      await db.insert(mobileSessions).values({
        id: family, install, userId, realm: "dev", scope: "member", build: 1, epoch: 0, revokeHash: randomUUID(), expiresAt: when(30),
      });
      await db.insert(pushDevices).values({ userId, install, family, digest: randomUUID(), seen });
      return { install, family };
    };
    const ios = await register("ios", when(0, -120_000));
    const android = await register("android", when(0, -60_000));
    const race = async (key: string, now: Date, count: number) => {
      const expires = new Date(+now + 3_600_000);
      // 낮은 우선순위를 먼저 넣는다. 동시에 실행된 두 작업자가 각기 다른 후보를 가져가서도 안 된다.
      assert.ok(await enqueueAd(userId, key + "-feature", "feature", now, expires));
      assert.ok(await enqueueAd(userId, key + "-event", "event", now, expires));
      assert.equal(await enqueueAd(userId, key + "-event", "event", now, expires), false);
      const dispatch = () => dispatchLocal(userId, now);
      const attempts = await contend(direct, walletLock, dispatch, dispatch);
      const sent = (await Promise.all(attempts)).flat();
      assert.equal(sent.length, count);
      if (sent.length) {
        const result = await direct.query("select key from mobile_deliveries where id=$1", [sent[0].deliveryId]);
        assert.equal(result.rows[0].key, "ad:" + key + "-event");
      }
    };

    await race("first", when(0), 1);
    await race("same-day", when(0, 60_000), 0);
    await db.update(pushDevices).set({ seen: when(1, -60_000) }).where(eq(pushDevices.install, ios.install));
    await race("second", when(1), 1);
    await race("weekly-limit", when(2), 0);
    await race("before-reset", when(7, -1), 0);
    await race("at-reset", when(7), 1);
    const { rows } = await direct.query(
      `select key, install, family, kst_day::text as day, reserved_at from mobile_deliveries
       where user_id=$1 and state='sent' order by reserved_at`, [userId],
    );
    assert.deepEqual(rows, [
      { key: "ad:first-event", ...android, day: "2027-03-01", reserved_at: when(0) },
      { key: "ad:second-event", ...ios, day: "2027-03-02", reserved_at: when(1) },
      { key: "ad:at-reset-event", ...ios, day: "2027-03-08", reserved_at: when(7) },
    ]);
    const skipped = await direct.query(
      `select count(*)::int as n from mobile_deliveries
       where user_id=$1 and state='cancelled' and reserved_at is null and install is null`, [userId],
    );
    assert.equal(skipped.rows[0].n, 9);
  });
});
