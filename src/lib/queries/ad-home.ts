import "server-only";
import { connection } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { christmasCoupon } from "@/components/events/gift-offer";
import { chatReturnPath } from "@/lib/chat/start-intent";
import { liveEvents } from "@/lib/event-catalog";
import { eventPhase, findEvent } from "@/lib/events";
import { openingLine } from "@/lib/home-quote";
import { publicAssetText } from "@/lib/intro-design";
import { coverImageUrl, listableWhere } from "@/lib/queries/characters";
import { getSetting } from "@/lib/settings";

/** 광고의 원래 공개 기간을 넘기지 않으며, 운영자가 먼저 내리거나 단축한 기간도 지킨다. */
export async function getAdHome(now: Date) {
  await connection();
  const campaign = findEvent("christmas-gift", now);
  if (!campaign || eventPhase(campaign, now) !== "open") return null;

  // 시드마다 ID가 다르므로 공식 작품으로 한정한다. 동명 공식 작품이 여럿이면 임의로 고르지 않는다.
  const [rows, events, bonusEnabled] = await Promise.all([
    db.select({
      id: characters.id,
      name: characters.name,
      imageUrl: coverImageUrl,
      scenarioId: sql<string | null>`${characters.scenarios}->0->>'id'`,
      title: sql<string | null>`${characters.scenarios}->0->>'title'`,
      firstMessage: sql<string | null>`left(${characters.scenarios}->0->>'firstMessage', 2000)`,
      hiddenUrls: sql<string[]>`array(select img->>'url' from jsonb_array_elements(${characters.images}) img
        where img->>'hidden' = 'true')`,
    }).from(characters).where(and(
      listableWhere(null), eq(characters.isOfficial, true), eq(characters.name, "도재윤"), eq(characters.pairing, "bl"),
    )).limit(2),
    liveEvents(),
    getSetting("signupBonusEnabled"),
  ]);
  const event = findEvent(campaign.slug, now, events);
  if (!event || eventPhase(event, now) !== "open" || rows.length !== 1) return null;

  const [work] = rows;
  if (!work.imageUrl || !work.scenarioId?.trim() || work.scenarioId.length > 200 || !work.firstMessage) return null;
  const hidden = work.hiddenUrls.map((url) => ({ url, hidden: true }));
  const scene = publicAssetText(work.title ?? "", hidden).trim();
  const quote = openingLine({ name: work.name, description: "", firstMessage: publicAssetText(work.firstMessage, hidden) });
  if (!scene || !quote) return null;

  const next = await chatReturnPath({ characterId: work.id, scenarioIndex: 0, scenarioId: work.scenarioId });
  return {
    id: work.id, name: work.name, imageUrl: work.imageUrl, scene, quote, next, bonusEnabled,
    offer: christmasCoupon(event, now) ? `/events/${event.slug}` : null,
  };
}

export type AdHomeData = NonNullable<Awaited<ReturnType<typeof getAdHome>>>;
