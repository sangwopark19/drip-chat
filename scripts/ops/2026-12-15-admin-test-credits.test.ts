import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { correctTestCredit } from "./2026-12-15-admin-test-credits";

// 명시적으로 실행하는 리허설. 로컬 initdb·pg_ctl과 새 전용 소켓만 쓴다. 기존 DB 주소는 받지 않는다.
test("12월 5일 수동 지급 정정 · 임시 PostgreSQL", async (t) => {
  mkdirSync(".data", { recursive: true });
  const dir = mkdtempSync(".data/credit-");
  const pg = (bin: string, ...args: string[]) => execFileSync(bin, ["-D", dir, ...args], { stdio: "pipe" });
  let started = false;
  t.after(() => {
    if (started) pg("pg_ctl", "-m", "fast", "-w", "stop");
    rmSync(dir, { recursive: true, force: true });
  });
  pg("initdb", "-U", "fixture", "--auth-local=trust", "--auth-host=reject", "--no-locale", "-E", "UTF8");
  pg("pg_ctl", "-l", `${dir}/log`, "-o", "-k . -p 5432 -c listen_addresses='' -c unix_socket_permissions=0700", "-w", "start");
  started = true;
  // Drizzle은 연결의 날짜 파서를 문자열 반환으로 바꾼다. 정정 도구는 CLI와 동일한 순수 postgres.js 연결을 쓴다.
  const connect = () => postgres({ host: dir, port: 5432, user: "fixture", database: "postgres", prepare: false, onnotice: () => {} });
  const migrator = connect();
  try {
    await migrate(drizzle(migrator), { migrationsFolder: "./drizzle" });
  } finally {
    await migrator.end();
  }
  const sql = connect();
  try {
    await sql`insert into "user" (id, name, email, role, points, stars) values
      ('op','op','op@example.invalid','admin',0,0), ('buyer','buyer','buyer@example.invalid','user',3460,0),
      ('maker','maker','maker@example.invalid','user',0,213)`;
    const [work] = await sql`insert into characters (creator_id) values ('maker') returning id`;
    await sql`insert into orders (id,user_id,kind,product_id,order_name,amount,status,provider)
      values ('fixture-order','buyer','charge','fixture','별개 주문',100,'paid','firstpay')`;
    await sql`insert into point_lots (user_id,kind,amount,remaining,source,order_id,created_at)
      values ('buyer','paid',100,100,'charge','fixture-order','2026-12-01 12:00+09'),
             ('buyer','bonus',40,0,'event',null,'2026-12-02 12:00+09')`;
    const [lot] = await sql`insert into point_lots (user_id,kind,amount,remaining,source,created_at,expires_at)
      values ('buyer','paid',5000,3360,'admin','2026-12-05 11:00+09','2027-12-07 23:59:59.999+09') returning id`;
    await sql`insert into admin_actions (admin_id,target_type,target_id,action,note,created_at)
      values ('op','user','buyer','point_grant','유료 5,000 · test','2026-12-05 11:00+09')`;
    await sql`insert into point_transactions (user_id,type,amount,bonus_amount,balance_after,description,created_at) values
      ('buyer','charge',100,0,100,'별개 주문','2026-12-01 12:00+09'),
      ('buyer','event',40,40,140,'보너스','2026-12-02 12:00+09'),
      ('buyer','admin',5000,0,5140,'운영자 지급(유료): test','2026-12-05 11:00+09')`;
    await sql`insert into point_transactions (user_id,type,amount,bonus_amount,balance_after,character_id,created_at)
      select 'buyer','chat',-240,case when i=1 then -40 else 0 end,5140-240*i,${work.id},
        timestamptz '2026-12-10 18:00+09' + i * interval '1 minute' from generate_series(1,7) i`;
    await sql`insert into star_transactions (user_id,amount,balance_after,type,character_id)
      values ('maker',213,213,'chat',${work.id})`;
    await sql`insert into creator_earnings (day,character_id,creator_id,paid_spent,bonus_spent,rate_bp,chats,stars)
      values ('2026-12-10',${work.id},'maker',1640,40,1300,7,213)`;

    const preview = () => correctTestCredit(sql, { mode: "preview", lotId: lot.id });
    const change = (mode: "apply" | "rollback", expected: string, operator = "op") =>
      correctTestCredit(sql, { mode, lotId: lot.id, expected, operator });
    const original = await preview();
    const immutable = async () => [
      ...await sql`select * from point_transactions where created_at < '2026-12-12 00:00+09' order by id`,
      ...await sql`select * from admin_actions where action='point_grant'`,
      ...await sql`select * from point_lots where order_id is not null`,
      ...await sql`select * from orders`, ...await sql`select * from creator_earnings`,
      ...await sql`select * from star_transactions`, ...await sql`select id,points,stars from "user" order by id`,
    ];
    const history = await immutable();

    await t.test("사전 확인은 쓰지 않으며 다른 실행자·확인값·주문 연결·감사 기록·사용 시점·잔량 이상 시 중단", async () => {
      assert.deepEqual([original.converted, original.balance, original.paid, original.dev], [false, 3460, 3460, 0]);
      await assert.rejects(change("apply", original.state, "buyer"), /관리자/);
      await assert.rejects(change("apply", "0".repeat(64)), /바뀌었/);
      await assert.rejects(correctTestCredit(sql, { mode: "apply", lotId: lot.id }), /사전 확인/);
      await sql`update point_lots set order_id='fixture-order' where id=${lot.id}`;
      await assert.rejects(preview(), /원지급/);
      await sql`update point_lots set order_id=null where id=${lot.id}`;
      await sql`update admin_actions set note='유료 5,000 · 정상 정정'`;
      await assert.rejects(preview(), /원지급/);
      await sql`update admin_actions set note='유료 5,000 · test'`;
      await sql`update point_transactions set created_at=created_at + interval '2 days' where type='chat'`;
      await assert.rejects(preview(), /사용 내역/);
      await sql`update point_transactions set created_at=created_at - interval '2 days' where type='chat'`;
      await sql`update point_lots set remaining=3359 where id=${lot.id}`;
      await assert.rejects(preview(), /잔량/);
      await sql`update point_lots set remaining=3360 where id=${lot.id}`;
      assert.deepEqual(await preview(), original);
    });

    await t.test("감사 기록 저장 실패 시 새 묶음·원장·원지급 잔량까지 모두 원복", async () => {
      await sql`alter table admin_actions add constraint fail_log check (action='point_grant')`;
      await assert.rejects(change("apply", original.state), { code: "23514" });
      await sql`alter table admin_actions drop constraint fail_log`;
      assert.deepEqual(await preview(), original);
    });

    await t.test("같은 지갑에서 먼저 시작한 차감이 대기 중 커밋되면 전환은 중단", async () => {
      let attempt: Promise<unknown> | undefined;
      await sql.begin(async (spend) => {
        await spend`update "user" set points=points-1 where id='buyer'`;
        await spend`update point_lots set remaining=remaining-1 where id=${lot.id}`;
        await spend`insert into point_transactions (user_id,type,amount,balance_after,description) values ('buyer','chat',-1,3459,'동시 차감')`;
        attempt = assert.rejects(change("apply", original.state), { code: "40001" });
        // 지갑 행을 실제로 기다리는 두 번째 연결을 확인한 뒤에만 커밋한다.
        for (let i = 0; i < 100; i++) {
          const [waiter] = await sql`select 1 from pg_stat_activity where wait_event_type='Lock' and query like '%for update%'`;
          if (waiter) return;
          await sql`select pg_sleep(0.01)`;
        }
        assert.fail("잠금 대기 확인 실패");
      });
      await attempt;
      await assert.rejects(preview(), /잔량/);
      await sql`update "user" set points=points+1 where id='buyer'`;
      await sql`update point_lots set remaining=remaining+1 where id=${lot.id}`;
      await sql`delete from point_transactions where description='동시 차감'`;
      assert.deepEqual(await preview(), original);
    });

    await t.test("동시 전환 2건 중 1건만 커밋하고 이후 재실행도 거절", async () => {
      const run = () => change("apply", original.state);
      const results = await Promise.allSettled([run(), run()]);
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
      const current = await preview();
      assert.deepEqual([current.balance, current.paid, current.dev], [3460, 100, 3360]);
      await assert.rejects(run(), /순서/);
      assert.deepEqual(await immutable(), history);
      const [dev] = await sql`select expires_at from point_lots where kind='dev'`;
      assert.equal(dev.expires_at.toISOString(), "2027-12-07T14:59:59.999Z");
    });

    await t.test("잔량이 같아도 전환 후 거래가 하나라도 추가되면 되돌리기를 중단", async () => {
      const current = await preview();
      const changes = await sql`insert into point_transactions (user_id,type,amount,bonus_amount,balance_after)
        values ('buyer','admin',-1,-1,3459),('buyer','admin',1,1,3460) returning id`;
      await assert.rejects(change("rollback", current.state), /바뀌었/);
      await assert.rejects(preview(), /되돌릴 수 없/);
      // 가상 장애 주입분만 제거하고 직전 상태로 복구한다.
      await sql`delete from point_transactions where id in ${sql(changes.map((r) => r.id))}`;
      assert.deepEqual(await preview(), current);
    });

    await t.test("되돌리기 1회만 허용하고 양방향 거래·감사 기록·기존 주문·213플로린 보존", async () => {
      const current = await preview();
      const restored = await change("rollback", current.state);
      assert.deepEqual([restored.balance, restored.paid, restored.dev], [3460, 3460, 0]);
      assert.deepEqual(await preview(), { ...restored, mode: "preview" });
      await assert.rejects(change("rollback", current.state), /이미 되돌렸/);
      await assert.rejects(change("apply", restored.state), /이미 되돌렸/);
      const entries = await sql`select amount,bonus_amount,balance_after from point_transactions
        where description like '테스트 지급 정정%' order by created_at`;
      assert.deepEqual(entries.map((r) => [r.amount,r.bonus_amount,r.balance_after]),
        [[-3360,0,100],[3360,3360,3460],[-3360,-3360,100],[3360,0,3460]]);
      const logs = await sql`select * from admin_actions where action <> 'point_grant'`;
      assert.equal(logs.length, 2);
      assert.ok(logs.every((r) => r.admin_id === "op" && JSON.parse(r.note).paid === lot.id));
      assert.deepEqual(await immutable(), history);
    });
  } finally {
    await sql.end();
  }
});
