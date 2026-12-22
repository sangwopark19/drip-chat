import "server-only";
import { and, count, eq, gte, inArray, sql, sum } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { PAY_METHODS, payMethodOf, type PayGateway, type PayMethod } from "@/lib/pay-methods";
import { REAL_WEB_PROVIDERS } from "@/lib/payment-types";

export type PayMethodStat = {
  gateway: PayGateway;
  method: PayMethod;
  /** 결제창을 열려고 만든 주문 수 (자동 충전 제외) */
  started: number;
  paid: number;
  /** 고객이 결제창·인증을 닫음 */
  canceled: number;
  failed: number;
  /** 결과 없이 남은 주문 (결제창을 연 채 떠남 또는 승인 확인 중) */
  open: number;
  /** 승인된 금액(원, 환불 전) */
  amount: number;
};

/** 결제사 취소 코드: 퍼스트페이 고객 취소·카드 인증 취소, 토스 결제창 닫기 */
const CANCELED = sql<boolean>`coalesce(${orders.failReason} ~ '^(9000|9121|PAY_PROCESS_CANCELED|USER_CANCEL)(:|$)', false)`;

/** 승인된 적이 있는 주문. 전액 환불하면 상태가 canceled로 바뀌므로 상태만 보면 결제창을 닫은 주문과 섞인다 */
const APPROVED = sql<boolean>`(${orders.status} = 'paid' or ${orders.paidAt} is not null)`;

/** 최근 며칠 동안 결제수단별로 실결제가 어디까지 갔는지. 주문 기록만 쓰므로 방문 분석을 끈 이용자도 센다. 요청마다 새로 읽는 화면에서만 부른다. */
export async function payMethodStats(days = 30): Promise<PayMethodStat[]> {
  const since = new Date(Date.now() - days * 24 * 60 * 60_000);
  const rows = await db.select({
    provider: orders.provider, method: orders.method, status: orders.status, approved: APPROVED, canceled: CANCELED, n: count(), amount: sum(orders.amount),
  }).from(orders)
    .where(and(inArray(orders.provider, [...REAL_WEB_PROVIDERS]), eq(orders.auto, false), gte(orders.createdAt, since)))
    .groupBy(orders.provider, orders.method, orders.status, APPROVED, CANCELED);

  const stats = new Map<string, PayMethodStat>();
  for (const row of rows) {
    const gateway: PayGateway = row.provider === "toss" ? "toss" : "firstpay";
    // 수단을 적기 전의 주문과 카드 결제창 주문은 카드로 센다.
    const method = payMethodOf(row.method) ?? "card";
    const key = `${gateway}.${method}`;
    const stat = stats.get(key) ?? { gateway, method, started: 0, paid: 0, canceled: 0, failed: 0, open: 0, amount: 0 };
    stat.started += row.n;
    if (row.approved) {
      stat.paid += row.n;
      stat.amount += Number(row.amount ?? 0);
    } else if (row.status === "pending") stat.open += row.n;
    else if (row.canceled || row.status === "canceled") stat.canceled += row.n;
    else stat.failed += row.n;
    stats.set(key, stat);
  }
  const order = (s: PayMethodStat) => PAY_METHODS.indexOf(s.method) * 2 + (s.gateway === "toss" ? 0 : 1);
  return [...stats.values()].sort((a, b) => order(a) - order(b));
}
