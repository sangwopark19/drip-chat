import "server-only";
import { lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { adGuestTrials, analyticsEvents, analyticsSessions, socialCallbackCounts } from "@/db/schema";
import { ANALYTICS_EVENT_RETENTION_DAYS, ANALYTICS_SESSION_RETENTION_DAYS } from "./retention-days";

/** 보관 기간이 지난 방문 기록을 지운다 (cron). 세션을 지우면 남은 이벤트도 함께 지워진다(FK cascade). */
export async function pruneAnalytics() {
  await db.delete(adGuestTrials).where(lt(adGuestTrials.firstAt, sql`now() - make_interval(days => ${ANALYTICS_EVENT_RETENTION_DAYS})`));
  await db.delete(socialCallbackCounts).where(
    lt(socialCallbackCounts.day, sql`to_char((now() at time zone 'Asia/Seoul')::date - ${ANALYTICS_EVENT_RETENTION_DAYS}::int, 'YYYY-MM-DD')`),
  );
  const events = await db
    .delete(analyticsEvents)
    .where(lt(analyticsEvents.createdAt, sql`now() - make_interval(days => ${ANALYTICS_EVENT_RETENTION_DAYS})`))
    .returning({ id: analyticsEvents.id });
  const sessions = await db
    .delete(analyticsSessions)
    .where(lt(analyticsSessions.lastSeenAt, sql`now() - make_interval(days => ${ANALYTICS_SESSION_RETENTION_DAYS})`))
    .returning({ id: analyticsSessions.id });
  return { events: events.length, sessions: sessions.length };
}
