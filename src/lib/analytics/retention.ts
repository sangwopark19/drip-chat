import "server-only";
import { and, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { adGuestTrials, analyticsEvents, analyticsSessions, socialCallbackCounts } from "@/db/schema";
import { ANALYTICS_EVENT_RETENTION_DAYS, ANALYTICS_SESSION_RETENTION_DAYS } from "./retention-days";

/** 한 문장이 조회 제한 15초(db/postgres.ts)를 넘지 않게 나눠 지우는 행 수와, 한 표에 쓰는 시간. 남은 행은 다음 날 이어서 지운다. */
const BATCH = 5_000;
const BUDGET_MS = 30_000;

async function sweep(removeBatch: () => Promise<unknown[]>) {
  const until = Date.now() + BUDGET_MS;
  let removed = 0;
  for (;;) {
    const count = (await removeBatch()).length;
    removed += count;
    if (count < BATCH || Date.now() >= until) return removed;
  }
}

/** 보관 기간이 지난 방문 기록을 지운다 (cron). 세션을 지우면 남은 이벤트도 함께 지워진다(FK cascade). */
export async function pruneAnalytics() {
  await db.delete(adGuestTrials).where(lt(adGuestTrials.firstAt, sql`now() - make_interval(days => ${ANALYTICS_EVENT_RETENTION_DAYS})`));
  await db.delete(socialCallbackCounts).where(
    lt(socialCallbackCounts.day, sql`to_char((now() at time zone 'Asia/Seoul')::date - ${ANALYTICS_EVENT_RETENTION_DAYS}::int, 'YYYY-MM-DD')`),
  );
  const oldEvents = db
    .select({ id: analyticsEvents.id })
    .from(analyticsEvents)
    .where(lt(analyticsEvents.createdAt, sql`now() - make_interval(days => ${ANALYTICS_EVENT_RETENTION_DAYS})`))
    .orderBy(analyticsEvents.createdAt)
    .limit(BATCH);
  const events = await sweep(() => db.delete(analyticsEvents).where(inArray(analyticsEvents.id, oldEvents)).returning({ id: analyticsEvents.id }));

  // last_seen_at에는 색인이 없어 그것만으로 찾으면 표 전체를 읽는다(방문마다 바뀌는 값이라 색인을 두면 저장이 느려진다).
  // 시작이 마지막 활동보다 앞서므로 시작 시각 색인으로 먼저 좁힌다. 동시에 저장돼 몇 초 뒤바뀐 행은 다음 날 지운다.
  const expired = sql`now() - make_interval(days => ${ANALYTICS_SESSION_RETENTION_DAYS})`;
  const oldSessions = db
    .select({ id: analyticsSessions.id })
    .from(analyticsSessions)
    .where(and(lt(analyticsSessions.startedAt, expired), lt(analyticsSessions.lastSeenAt, expired)))
    .orderBy(analyticsSessions.startedAt)
    .limit(BATCH);
  const sessions = await sweep(() => db.delete(analyticsSessions).where(inArray(analyticsSessions.id, oldSessions)).returning({ id: analyticsSessions.id }));
  return { events, sessions };
}
