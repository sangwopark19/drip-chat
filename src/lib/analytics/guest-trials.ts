import "server-only";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { adGuestTrials, analyticsSessions, guestChats } from "@/db/schema";
import { AD_WORK, advertisedScene, communityScene, type GuestView } from "@/lib/guest/scenes";

const id = z.string().regex(/^[a-zA-Z0-9_-]{8,40}$/);
export const visitSchema = z.strictObject({ session: id, visitor: id });

/** 최초로 답변을 저장한 광고·커뮤니티 방문에 고정한다. 다시 연 탭이나 외부 브라우저에 중복 귀속시키지 않는다. */
export async function measureGuestReply(view: GuestView, visit: z.infer<typeof visitSchema>) {
  if (view.left === 0) {
    // 광고 작품에서 시작해 다른 작품에서 마지막 답변을 받아도 같은 브라우저의 체험을 마친 것으로 센다.
    await db.update(adGuestTrials).set({ completedAt: sql`now()` }).where(and(isNull(adGuestTrials.completedAt),
      sql`${adGuestTrials.guestId} in (select g.id from ${guestChats} g join ${guestChats} own on split_part(own.owner_hash, ':', 1) = split_part(g.owner_hash, ':', 1) where own.id = ${view.id})`));
  }
  if (view.work !== AD_WORK || view.turns.length !== 1) return;
  const [s] = await db.select({
    utm_source: analyticsSessions.utmSource, utm_campaign: analyticsSessions.utmCampaign,
    utm_medium: analyticsSessions.utmMedium, utm_content: analyticsSessions.utmContent, utm_term: analyticsSessions.utmTerm,
  }).from(analyticsSessions).where(and(
    eq(analyticsSessions.id, visit.session), eq(analyticsSessions.visitorId, visit.visitor),
    eq(analyticsSessions.consent, true), eq(analyticsSessions.landingPath, "/character/" + AD_WORK),
    gt(analyticsSessions.startedAt, sql`now() - interval '24 hours'`),
  ));
  if (!s || (advertisedScene(AD_WORK, s) ?? communityScene(AD_WORK, s)) !== view.scene) return;
  await db.insert(adGuestTrials).values({ sessionId: visit.session, guestId: view.id }).onConflictDoNothing();
}

/** 이관 성공 후에만 호출한다. 복사된 마지막 메시지 시각을 고정해 재시도나 복사 자체를 재개로 세지 않는다. */
export async function measureTransfer(guestId: string, roomId: string, userId: string) {
  await db.execute(sql`
    update ad_guest_trials t set guest_id = null, room_id = r.id, user_id = r.user_id,
      imported_through = r.last_message_at
    from guest_chats g join chat_rooms r on g.room_id = r.id
    where t.guest_id = g.id and g.id = ${guestId} and r.id = ${roomId} and r.user_id = ${userId}
      and r.character_id = ${AD_WORK} and r.ad_scene is not null
  `);
}
