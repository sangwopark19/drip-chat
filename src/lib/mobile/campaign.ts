import "server-only";
import { createHmac } from "node:crypto";
import { and, eq, gt, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { adminActions, deliveries, mobileControls, mobileInstalls, mobileSessions, pushDevices, user } from "@/db/schema";
import { hasConsent } from "./auth/consent";
import { listWorks } from "@/lib/access";
import { dispatchLocal, dispatchLive, enqueueAd } from "./push";
import { getSetting } from "@/lib/settings";

export const campaign = z
  .strictObject({
    kind: z.enum(["event", "feature", "recommend"]),
    night: z.boolean(),
    workId: z.uuid().optional(),
    key: z.uuid(),
    due: z.iso.datetime(),
    expires: z.iso.datetime(),
  })
  .refine((c) => (c.kind === "event" || !c.night) && (c.kind === "recommend") === !!c.workId && c.due < c.expires);
type Campaign = z.infer<typeof campaign>;
export async function previewCampaign(input: Campaign) {
  const value = campaign.parse(input);
  const now = new Date();
  const targets = await db
    .selectDistinct({ id: pushDevices.userId })
    .from(pushDevices)
    .innerJoin(mobileInstalls, eq(pushDevices.install, mobileInstalls.id))
    .innerJoin(mobileControls, eq(mobileControls.platform, mobileInstalls.platform))
    .innerJoin(mobileSessions, eq(mobileSessions.id, pushDevices.family))
    .where(and(eq(mobileControls.ads, true), isNull(mobileSessions.revokedAt), gt(mobileSessions.expiresAt, now)));
  const eligible = [];
  for (const { id } of targets) {
    if (
      (await hasConsent(db, id, "ad")) &&
      (!value.workId || (await listWorks(db, id)).some((w) => w.workId === value.workId))
    )
      eligible.push(id);
  }
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw Error("config");
  const proof = createHmac("sha256", secret)
    .update("campaign-v1")
    .update(JSON.stringify([value, eligible.sort()]))
    .digest("hex");
  return { eligible, proof };
}
export async function scheduleCampaign(actor: string, input: Campaign, proof: string) {
  const { eligible, proof: current } = await previewCampaign(input);
  if (current !== proof || Date.parse(input.expires) <= Date.now()) return false;
  const { key, kind, workId, night, due, expires } = input;
  return db.transaction(async (tx) => {
    for (const userId of eligible) {
      await tx
        .insert(deliveries)
        .values({
          userId,
          kind,
          key: (night ? "night:" : "ad:") + key,
          workId,
          due: new Date(due),
          expires: new Date(expires),
        })
        .onConflictDoNothing();
    }
    await tx
      .insert(adminActions)
      .values({
        adminId: actor,
        targetType: "mobile_campaign",
        targetId: key,
        action: process.env.NODE_ENV === "production" ? "schedule" : "schedule_mock",
        note: String(eligible.length),
      });
    return true;
  });
}

export async function sweepLocal(now = new Date()) {
  if (process.env.NODE_ENV === "production") throw Error("local_only");
  return sweep(now, false);
}
export async function sweepLive() {
  if (process.env.NODE_ENV !== "production") throw Error("production_only");
  return sweep(new Date(), true);
}
async function sweep(now: Date, live: boolean) {
  if ((!live || now.getUTCHours() === 0 && now.getUTCMinutes() < 5) && await getSetting("welcomeBackEnabled")) {
    const candidates = await db
      .select({ id: user.id, last: user.lastActiveAt })
      .from(user)
      .innerJoin(pushDevices, eq(pushDevices.userId, user.id))
      .where(
        and(
          isNull(user.deletionRequestedAt),
          lt(user.lastActiveAt, new Date(+now - 14 * 86400000)),
          sql`(${user.welcomeBackNotifiedAt} is null or ${user.welcomeBackNotifiedAt}<${user.lastActiveAt})`,
        ),
      );
    for (const r of candidates) {
      if (!r.last) continue;
      const due = new Date(now);
      due.setUTCHours(0, 0, 0, 0);
      if (+now - +due >= 11.5 * 3600000) due.setUTCDate(due.getUTCDate() + 1);
      await enqueueAd(r.id, "return:" + r.last.toISOString(), "return", due, new Date(+due + 11.5 * 3600000));
    }
  }
  const rows = await db
    .selectDistinct({ id: deliveries.userId })
    .from(deliveries)
    .where(and(eq(deliveries.state, "ready"), lte(deliveries.due, now)))
    .limit(100);
  let done = 0;
  for (const r of rows) done += live ? await dispatchLive(r.id) : (await dispatchLocal(r.id, now)).length;
  return { accounts: rows.length, done };
}

export function deliveryCounts() {
  return db
    .select({ kind: deliveries.kind, state: deliveries.state, count: sql<number>`count(*)::int` })
    .from(deliveries)
    .where(inArray(deliveries.state, ["ready", "sent", "cancelled", "reserved", "failed", "invalid", "uncertain"]))
    .groupBy(deliveries.kind, deliveries.state);
}
