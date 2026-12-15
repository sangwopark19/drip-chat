import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { z } from "zod";

/**
 * 12월 5일 운영자 테스트 지급 한 건만 정정한다. 자동 마이그레이션과 별개이며 .env를 읽지 않는다.
 * 기본은 읽기 전용. 운영 실행과 되돌리기는 각각 승인 후에만 한다. docs/DEPLOYMENT.md 참고.
 */
const inputSchema = z.object({
  mode: z.enum(["preview", "apply", "rollback"]),
  lotId: z.uuid(),
  operator: z.string().trim().min(1).optional(),
  expected: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
const MOVE = 3360;
const APPLY = "admin_test_credit_to_dev";
const UNDO = "admin_test_credit_restore";

class Stop extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Stop(message);
}

type Tx = postgres.TransactionSql;

// 거래가 추가된 뒤 잔액이 다시 같아진 경우도 감지한다. 지문에 들어간 원문은 출력하지 않는다.
async function wallet(tx: Tx, id: string, grantAction: string) {
  const [row] = await tx`
    with lots as (
      select sum(remaining)::int as total,
        coalesce(sum(remaining) filter (where kind = 'paid'), 0)::int as paid,
        coalesce(sum(remaining) filter (where kind = 'dev'), 0)::int as dev,
        jsonb_agg(to_jsonb(l) order by id) as history
      from point_lots l where user_id = ${id}
    ), ledger as (
      select sum(amount)::int as total, sum(bonus_amount)::int as bonus,
        jsonb_agg(to_jsonb(t) order by id) as history
      from point_transactions t where user_id = ${id}
    )
    select u.points, lots.paid, lots.dev, ledger.bonus,
      (u.points = lots.total and u.points = ledger.total) as balanced,
      encode(sha256(convert_to(jsonb_build_array(u.points, lots.history, ledger.history, to_jsonb(a))::text, 'UTF8')), 'hex') as state
    from "user" u cross join lots cross join ledger cross join admin_actions a
    where u.id = ${id} and a.id = ${grantAction}`;
  check(row?.balanced, "지갑·묶음·거래 합계가 일치하지 않습니다.");
  return row;
}

export async function correctTestCredit(sql: postgres.Sql, input: z.input<typeof inputSchema>) {
  const parsed = inputSchema.safeParse(input);
  check(parsed.success, "모드, 대상 묶음 UUID, 실행자 또는 지문 형식을 확인하세요.");
  const { mode, lotId, operator, expected } = parsed.data;
  const writing = mode !== "preview";
  return sql.begin(writing ? "isolation level repeatable read" : "isolation level repeatable read read only", async (tx) => {
    await tx`set local lock_timeout = '3s'`;
    await tx`set local statement_timeout = '15s'`;
    await tx`set local time zone 'UTC'`;
    await tx`set local search_path = pg_catalog, public`;
    // 앱의 차감·환불과 같은 잠금 순서. 미리보기 뒤 대기 중 바뀐 행도 직렬화 오류로 중단된다.
    const [owner] = await tx`
      select id from "user" where id = (select user_id from point_lots where id = ${lotId})
        and deletion_requested_at is null ${writing ? tx`for update` : tx``}`;
    check(owner, "대상 계정을 확인할 수 없습니다.");
    const id: string = owner.id;
    if (writing) {
      check(operator && expected, "쓰기에는 실행 관리자와 사전 확인한 지문이 모두 필요합니다.");
      const admins = await tx`select id from "user" where id = ${operator} and role = 'admin'
        and deletion_requested_at is null and (suspended_until is null or suspended_until <= now()) for share`;
      check(admins.length === 1, "실행 관리자를 확인할 수 없습니다.");
      await tx`select id from point_lots where user_id = ${id} order by id for update`;
    }

    // 당시 개별 지급은 묶음·거래·감사 기록을 한 트랜잭션에서 만들었다. 세 행의 now()가 정확히 같아야 한다.
    const matches = await tx`
      select l.id, l.remaining, l.expires_at, l.created_at, t.id as grant_tx, a.id as grant_action
      from point_lots l
      join point_transactions t on t.user_id = l.user_id and t.created_at = l.created_at
        and t.type = 'admin' and t.amount = 5000 and t.bonus_amount = 0 and t.character_id is null
        and t.description = '운영자 지급(유료): test'
      join admin_actions a on a.target_type = 'user' and a.target_id = l.user_id and a.created_at = l.created_at
        and a.action = 'point_grant' and a.note = '유료 5,000 · test' and a.admin_id is not null
      where l.user_id = ${id} and l.kind = 'paid' and l.source = 'admin' and l.amount = 5000
        and l.order_id is null and l.reward_order_id is null
        and l.created_at >= '2026-12-05 00:00+09' and l.created_at < '2026-12-06 00:00+09'
        and l.expires_at = '2027-12-07 23:59:59.999+09' and l.expires_at > now()
        and l.expired_remaining = 0 and l.expiry_notified_at is null and l.lapsed_at is null
      ${writing ? tx`for share of t, a` : tx``}`;
    const [lot] = matches;
    check(matches.length === 1 && lot.id === lotId, "원지급 묶음·거래·관리자 기록이 한 건으로 일치하지 않습니다.");

    const audit = await tx`select action, note from admin_actions where target_type = 'user' and target_id = ${id}
      and action in (${APPLY}, ${UNDO}) ${writing ? tx`for share` : tx``}`;
    const applied = audit.find((a) => a.action === APPLY);
    const restored = audit.find((a) => a.action === UNDO);
    const converted = !!applied && !restored;
    check(!audit.length || (audit.length === 1 && converted) || (audit.length === 2 && applied && restored && !writing),
      "이미 되돌렸거나 정정 기록이 중복됐습니다.");
    check(mode === "preview" || (mode === "rollback") === converted, "이미 처리했거나 실행 순서가 잘못됐습니다.");
    check(lot.remaining === (converted ? 0 : MOVE), "원지급 잔량이 달라졌습니다.");
    const source = `admin_test_credit:${lotId}`;
    const dev = await tx`select id, kind, amount, remaining from point_lots where user_id = ${id} and source = ${source}`;
    const before = await wallet(tx, id, lot.grant_action);
    if (writing) check(expected === before.state, "사전 확인 이후 지갑이나 원장이 바뀌었습니다.");

    if (!applied) {
      check(dev.length === 0, "전환 묶음이 이미 있습니다.");
      // 과거 거래에는 묶음 ID가 없다. 다른 유료 움직임이 한 건이라도 섞이면 이 자동 정정을 쓰지 않는다.
      const [usage] = await tx`
        select count(*)::int as n, sum(-t.amount)::int as total, sum(t.bonus_amount - t.amount)::int as paid,
          bool_and(t.type in ('chat', 'length') and t.amount < t.bonus_amount and t.bonus_amount <= 0
            and t.created_at >= '2026-12-10 00:00+09' and t.created_at < '2026-12-12 00:00+09'
            and c.creator_id is not null and c.creator_id <> t.user_id) as valid
        from point_transactions t left join characters c on c.id = t.character_id
        where t.user_id = ${id} and t.created_at >= ${lot.created_at} and t.id <> ${lot.grant_tx}
          and t.amount <> t.bonus_amount`;
      check(usage.n === 7 && usage.total === 1680 && usage.paid === 1640 && usage.valid,
        "지급 이후 유료 사용 내역이 점검한 7건과 다릅니다.");
    } else {
      const saved = JSON.parse((restored ?? applied).note);
      check(dev.length === 1 && dev[0].id === saved.dev && dev[0].kind === "dev"
        && dev[0].remaining === (converted ? MOVE : 0) && dev[0].amount === MOVE && saved.paid === lotId && saved.after === before.state,
        "정정 이후 묶음이나 거래가 바뀌어 자동으로 되돌릴 수 없습니다.");
    }

    const report = {
      mode, converted, restored: !!restored, originalPaid: 5000, usedPaid: 5000 - MOVE, remaining: MOVE,
      balance: before.points, paid: before.paid, dev: before.dev, state: before.state,
    };
    if (!writing) return report;

    // 원지급 5,000개와 과거 소비는 그대로 둔다. 유효기간을 늘리거나 없애지 않는다.
    const updated = await tx`update point_lots set remaining = ${converted ? MOVE : 0}
      where id = ${lotId} and remaining = ${lot.remaining} returning id`;
    check(updated.length === 1, "원지급 잔량 갱신 실패");
    const moved = converted
      ? await tx`update point_lots set remaining = 0 where id = ${dev[0].id} and remaining = ${MOVE} returning id`
      : await tx`insert into point_lots (user_id, kind, amount, remaining, source, expires_at)
          values (${id}, 'dev', ${MOVE}, ${MOVE}, ${source}, ${lot.expires_at}) returning id`;
    check(moved.length === 1, "개발용 잔량 갱신 실패");

    const label = converted ? "테스트 지급 정정 취소" : "테스트 지급 정정";
    const pair = await tx`insert into point_transactions (user_id, type, amount, bonus_amount, balance_after, description, created_at)
      values (${id}, 'admin', ${-MOVE}, ${converted ? -MOVE : 0}, ${before.points - MOVE},
              ${label + (converted ? " · 개발용 차감" : " · 유료 차감")}, now() - interval '1 millisecond'),
             (${id}, 'admin', ${MOVE}, ${converted ? 0 : MOVE}, ${before.points},
              ${label + (converted ? " · 유료 복원" : " · 개발용 지급")}, now())
      returning id`;
    const after = await wallet(tx, id, lot.grant_action);
    const delta = converted ? -MOVE : MOVE;
    check(pair.length === 2 && after.points === before.points && after.dev === before.dev + delta
      && after.paid === before.paid - delta && after.bonus === before.bonus + delta, "전환 후 잔액 또는 거래 검증 실패");
    const note = JSON.stringify({
      paid: lotId, dev: moved[0].id, amount: MOVE, grant: lot.grant_action, original: lot.grant_tx,
      transfers: pair.map((t) => t.id), before: before.state, after: after.state,
    });
    const logged = await tx`insert into admin_actions (admin_id, target_type, target_id, action, note)
      values (${operator!}, 'user', ${id}, ${converted ? UNDO : APPLY}, ${note}) returning id`;
    check(logged.length === 1, "감사 기록 저장 실패");
    return { ...report, converted: !converted, restored: converted, paid: after.paid, dev: after.dev, state: after.state };
  });
}

async function main() {
  const url = process.env.AREUN_CREDIT_DATABASE_URL;
  check(url && /^postgres(ql)?:\/\//.test(url), "전용 DB 연결 설정이 필요합니다.");
  check(process.argv.length <= 3, "모드 한 개만 지정하세요.");
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  try {
    const result = await correctTestCredit(sql, {
      mode: (process.argv[2] ?? "preview") as z.input<typeof inputSchema>["mode"],
      lotId: process.env.AREUN_CREDIT_LOT ?? "",
      operator: process.env.AREUN_CREDIT_OPERATOR,
      expected: process.env.AREUN_CREDIT_STATE,
    });
    console.log(result);
  } finally {
    await sql.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Stop ? error.message : "DB 연결 또는 처리 실패. 다시 쓰기 전에 읽기 전용으로 결과를 확인하세요.");
    process.exitCode = 1;
  });
}
