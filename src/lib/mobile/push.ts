import "server-only";
import { createHmac } from "node:crypto";
import { and, desc, eq, gt, isNull, lte, ne, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  workVersions,
  appSettings,
  mobileControls,
  mobileInstalls,
  follows,
  pushFollows,
  characters,
  deliveries as d,
  mobileSessions,
  roomPositions,
  pushDevices,
  pushPreferences,
  user,
} from "@/db/schema";
import { authorizeRoom, listWorks } from "@/lib/access";
import { eligibleWork } from "@/lib/access/works";
import { response } from "@/lib/access/start";
import { getConsents, hasConsent, revokePushConsent } from "./auth/consent";
import { digest, proof, type Principal } from "./auth/session";
import { kstDay, shiftDay } from "@/lib/points";

import { authorization, deliver, enabled, openToken, sealToken, validToken, type Delivery } from "./push-provider";

const week = 168 * 3600000;
export const returnDue = (last: Date, now: Date) => +now - +last > 2 * week;
function optOut(delivery: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) throw Error("config");
  return createHmac("sha256", secret)
    .update("push/unsubscribe/" + delivery)
    .digest("base64url");
}
const priority = ["event", "return", "recommend", "new", "feature"];
export function adTime(now: Date, nightEvent: boolean, allowNight: boolean) {
  const minutes = (Math.floor(+now / 60_000) + 540) % 1440;
  if (minutes >= 480 && minutes < 1230) return now;
  if (!nightEvent || (minutes >= 480 && minutes < 1260)) return null;
  if (allowNight) return minutes >= 1435 ? null : now;
  const day = minutes >= 1260 ? shiftDay(kstDay(now), 1) : kstDay(now);
  return new Date(day + "T09:00:00+09:00");
}
export async function enqueueAd(
  userId: string,
  key: string,
  kind: "event" | "return" | "recommend" | "feature" | "new",
  due: Date,
  expires: Date,
  opts: { workId?: string; night?: boolean } = {},
) {
  if (due >= expires || (opts.night && kind !== "event") || (["new", "recommend"].includes(kind) && !opts.workId))
    return false;
  const [saved] = await db
    .insert(d)
    .values({ userId, kind, key: (opts.night ? "night:" : "ad:") + key, due, expires, workId: opts.workId })
    .onConflictDoNothing()
    .returning({ id: d.id });
  return !!saved;
}
export async function unsubscribe(optOutProof: string) {
  const [row] = await db
    .select({ userId: d.userId, rev: d.consentSeq })
    .from(d)
    .where(eq(d.optOutHash, digest(optOutProof)));
  if (row?.rev) await db.transaction((tx) => revokePushConsent(tx, row.userId, row.rev!));
}
export async function dispatchLocal(userId: string, now = new Date()) {
  if (process.env.NODE_ENV === "production") throw Error("local_only");
  return reserveDeliveries(userId, now, false);
}

async function reserveDeliveries(userId: string, now: Date, live: boolean) {
  return db.transaction(async (tx) => {
    const [member] = await tx.select().from(user).where(eq(user.id, userId)).for("update");
    if (!member || member.deletionRequestedAt || (member.suspendedUntil && member.suspendedUntil > now)) return [];
    const pending = await tx
      .select()
      .from(d)
      .where(and(eq(d.userId, userId), eq(d.state, "ready"), lte(d.due, now)))
      .for("update");
    pending.sort(
      (a, b) => priority.indexOf(a.kind) - priority.indexOf(b.kind) || +a.expires - +b.expires || a.id.localeCompare(b.id),
    );
    const devices = await tx
      .select({ install: pushDevices.install, family: pushDevices.family, ads: mobileControls.ads })
      .from(pushDevices)
      .innerJoin(mobileInstalls, eq(mobileInstalls.id, pushDevices.install))
      .leftJoin(mobileControls, eq(mobileControls.platform, mobileInstalls.platform))
      .innerJoin(mobileSessions, eq(pushDevices.family, mobileSessions.id))
      .where(
        and(
          eq(pushDevices.userId, userId),
          eq(mobileInstalls.realm, live ? "prod" : "dev"),
          eq(mobileInstalls.epoch, mobileSessions.epoch),
          isNull(mobileInstalls.disabledAt),
          eq(mobileSessions.userId, userId),
          gt(mobileSessions.expiresAt, now),
          isNull(mobileSessions.revokedAt),
          gt(pushDevices.seen, new Date(+now - 90 * 86400000)),
        ),
      )
      .orderBy(desc(pushDevices.seen), pushDevices.install);
    const [prefs] = await tx.select().from(pushPreferences).where(eq(pushPreferences.userId, userId));
    const ad = (await getConsents(tx, userId)).find((c) => c.topic === "ad");
    const night = await hasConsent(tx, userId, "night");
    const sent = await tx
      .select({ day: d.day })
      .from(d)
      .where(and(eq(d.userId, userId), ne(d.kind, "reply"), gt(d.reservedAt, new Date(+now - week))));
    let canAd = ad?.action === "allow" && sent.length < 2 && !sent.some((s) => s.day === kstDay(now));
    const output: (Delivery & { v: number })[] = [];
    for (const job of pending) {
      const where = eq(d.id, job.id);
      const cancel = () => tx.update(d).set({ state: "cancelled" }).where(where);
      if (job.expires <= now || !devices.length) {
        await cancel();
        continue;
      }
      const reply = job.kind === "reply";
      const device = reply
        ? (devices.find((device) => device.install === job.install) ?? devices[0])
        : devices.find((x) => x.ads);
      if (!device) {
        await cancel();
        continue;
      }
      const { install, family } = device;
      if (reply) {
        if (
          !prefs?.reply ||
          !job.family ||
          !devices.some((x) => x.family === job.family) ||
          !job.roomId ||
          !(await authorizeRoom(tx, userId, job.roomId))
        ) {
          await cancel();
          continue;
        }
        const seen = await tx
          .select()
          .from(roomPositions)
          .where(and(eq(roomPositions.userId, userId), eq(roomPositions.roomId, job.roomId)));
        if (seen.some((s) => s.readSeq >= (job.readSeq ?? 0) || (s.foreground && +now - +s.heartbeat < 45000))) {
          await cancel();
          continue;
        }
      } else {
        if (!canAd || !priority.includes(job.kind)) {
          await cancel();
          continue;
        }
        if (job.kind === "new" && job.workId) {
          const [selected] = await tx
            .select({ id: follows.followingId })
            .from(follows)
            .innerJoin(pushFollows, and(eq(pushFollows.userId, userId), eq(pushFollows.creatorId, follows.followingId)))
            .innerJoin(characters, eq(characters.creatorId, follows.followingId))
            .where(and(eq(characters.id, job.workId), eq(follows.followerId, userId)));
          if (!selected) {
            await cancel();
            continue;
          }
        }
        if (job.workId && !(await listWorks(tx, userId)).some((w) => w.workId === job.workId)) {
          await cancel();
          continue;
        }
        const next = adTime(now, job.key.startsWith("night:") && job.kind === "event", night);
        if (!next || next >= job.expires) {
          await cancel();
          continue;
        }
        if (next > now) {
          await tx.update(d).set({ due: next }).where(where);
          continue;
        }
        if (job.kind === "return") {
          const [feature] = await tx.select().from(appSettings).where(eq(appSettings.key, "welcomeBackEnabled"));
          if (feature?.value !== true) {
            await cancel();
            continue;
          }
          const last = member.lastActiveAt;
          if (
            !last ||
            job.key !== "ad:return:" + last.toISOString() ||
            !returnDue(last, now) ||
            (member.welcomeBackNotifiedAt && member.welcomeBackNotifiedAt >= last)
          ) {
            await cancel();
            continue;
          }
          await tx.update(user).set({ welcomeBackNotifiedAt: now }).where(eq(user.id, userId));
        }
        canAd = false;
      }
      const token = reply ? null : optOut(job.id);
      await tx
        .update(d)
        .set({
          day: kstDay(now),
          install,
          family,
          reservedAt: now,
          state: live ? "reserved" : "sent",
          consentSeq: reply ? null : ad?.rev,
          optOutHash: token ? digest(token) : null,
        })
        .where(where);
      output.push({ v: 1, kind: reply ? "reply" : "ad", deliveryId: job.id, ...(token ? { optOutProof: token } : {}) });
    }
    return output;
  });
}

export async function pushRoute(request: Request, path: string, p: Principal | null) {
  if (path === "/push/unsubscribe" && request.method === "POST") {
    const input = z.strictObject({ optOutProof: proof }).parse(await request.json());
    await unsubscribe(input.optOutProof);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  }
  if (!p?.userId || p.scope !== "member" || p.channel !== "native") return null;
  const { userId, install, familyId } = p;
  if (path === "/preferences/creators" && request.method === "GET") {
    const rows = await db
      .select({ id: characters.creatorId, title: workVersions.source, selected: pushFollows.creatorId })
      .from(follows)
      .innerJoin(characters, eq(follows.followingId, characters.creatorId))
      .innerJoin(workVersions, eq(workVersions.workId, characters.id))
      .leftJoin(pushFollows, and(eq(pushFollows.userId, userId), eq(pushFollows.creatorId, characters.creatorId)))
      .where(and(eq(follows.followerId, userId), eligibleWork(userId, true)));
    const visible = new Map(rows.map((row) => [row.id, { id: row.id, title: row.title.name, selected: !!row.selected }]));
    return response(200, { items: [...visible.values()] });
  }
  const follow = path.match(/^\/preferences\/creators\/([a-zA-Z0-9_-]{1,128})$/);
  if (follow && ["PUT", "DELETE"].includes(request.method)) {
    const creatorId = follow[1];
    if (request.method === "PUT") {
      const [exists] = await db
        .select()
        .from(follows)
        .where(and(eq(follows.followerId, userId), eq(follows.followingId, creatorId)));
      if (!exists) return response(404, "unavailable");
      await db.insert(pushFollows).values({ userId, creatorId }).onConflictDoNothing();
    } else await db.delete(pushFollows).where(and(eq(pushFollows.userId, userId), eq(pushFollows.creatorId, creatorId)));
    return response(200, { selected: request.method === "PUT" });
  }
  if (path === "/devices/current" && request.method === "PUT") {
    const input = z.strictObject({ enabled: z.boolean(), token: z.string().max(4096).optional() }).parse(await request.json());
    if (input.enabled) {
      if (p.realm === "prod" && (!enabled(p.platform) || !input.token || !validToken(p.platform, input.token)))
        return response(403, "restricted");
      if (p.realm !== "prod" && input.token) return response(400, "invalid_input");
      const token = input.token ?? "mock:" + install;
      const hash = digest(token);
      const encryptedToken = input.token ? sealToken(familyId, token) : null;
      await db.transaction(async tx => {
        await tx.delete(pushDevices).where(or(eq(pushDevices.digest, hash), eq(pushDevices.install, install)));
        await tx.insert(pushDevices).values({ userId, install, family: familyId, digest: hash, encryptedToken });
      });
    } else await db.delete(pushDevices).where(and(eq(pushDevices.family, familyId), eq(pushDevices.userId, userId)));
    return response(200, { enabled: input.enabled });
  }
  if (path === "/preferences/push") {
    if (request.method === "PUT") {
      const { reply } = z.strictObject({ reply: z.boolean() }).parse(await request.json());
      await db.transaction(async (tx) => {
        await tx
          .insert(pushPreferences)
          .values({ userId, reply })
          .onConflictDoUpdate({ target: pushPreferences.userId, set: { reply } });
        if (p.realm === "dev") await tx
          .insert(pushDevices)
          .values({ userId, install, family: familyId, digest: digest("mock:" + install) })
          .onConflictDoUpdate({ target: pushDevices.install, set: { family: familyId, userId, seen: new Date() } });
      });
    } else if (request.method !== "GET") return response(400, "invalid_input");
    const [prefs] = await db.select().from(pushPreferences).where(eq(pushPreferences.userId, userId));
    return response(200, { reply: prefs?.reply ?? false });
  }
  if (path === "/inbox" && request.method === "GET") {
    if (p.realm === "dev") await dispatchLocal(userId);
    const rows = await db
      .select()
      .from(d)
      .where(
        and(
          eq(d.userId, userId),
          eq(d.install, install),
          eq(d.family, familyId),
          eq(d.state, "sent"),
          gt(d.expires, new Date()),
        ),
      )
      .orderBy(desc(d.reservedAt));
    const items = [];
    for (const row of rows) {
      if (row.kind === "reply" && row.roomId && (await authorizeRoom(db, userId, row.roomId)))
        items.push({ deliveryId: row.id, kind: "reply" });
      if (priority.includes(row.kind) && row.optOutHash && row.consentSeq) {
        const consent = (await getConsents(db, userId)).find((c) => c.topic === "ad");
        if (consent?.rev !== row.consentSeq || consent.action !== "allow") continue;
        if (row.workId && !(await listWorks(db, userId)).some((w) => w.workId === row.workId)) continue;
        const optOutProof = optOut(row.id);
        if (digest(optOutProof) === row.optOutHash)
          items.push({ deliveryId: row.id, kind: "ad", optOutProof, category: row.kind });
      }
    }
    return response(200, { items });
  }
  if (path === "/resolve" && request.method === "POST") {
    const { deliveryId } = z.strictObject({ deliveryId: z.uuid() }).parse(await request.json());
    const [row] = await db
      .select()
      .from(d)
      .where(
        and(
          eq(d.userId, userId),
          eq(d.install, install),
          eq(d.family, familyId),
          eq(d.state, "sent"),
          eq(d.id, deliveryId),
          eq(d.kind, "reply"),
          gt(d.expires, new Date()),
        ),
      );
    if (!row?.roomId || !(await authorizeRoom(db, userId, row.roomId))) return response(404, "unavailable");
    return response(200, { screen: "room", roomId: row.roomId });
  }
  return null;
}

// 외부 통신 전에 선점을 커밋한다. 응답 유실은 자동으로 재발송하지 않는다.
export async function dispatchLive(userId: string) {
  if (process.env.NODE_ENV !== "production") throw Error("production_only");
  const items = await reserveDeliveries(userId, new Date(), true);
  let sent = 0;
  for (const item of items) {
    const where = and(eq(d.id, item.deliveryId), eq(d.userId, userId), eq(d.state, "reserved"));
    let result = "cancelled";
    let sending = false;
    try {
      const [job] = await db.select().from(d).where(where);
      if (!job?.family || !job.install) continue;
      const [device] = await db.select({ platform: mobileInstalls.platform, token: pushDevices.encryptedToken,
        hash: pushDevices.digest }).from(pushDevices)
        .innerJoin(mobileInstalls, eq(mobileInstalls.id, pushDevices.install))
        .where(and(eq(pushDevices.family, job.family), eq(pushDevices.userId, userId)));
      if (!device?.token || !enabled(device.platform)) continue;
      const token = openToken(job.family, device.token);
      const auth = await authorization(device.platform);
      const now = new Date();
      if (job.expires <= now || job.day !== kstDay(now)) continue;
      if (item.kind === "reply") {
        if (!job.roomId || !(await authorizeRoom(db, userId, job.roomId))) continue;
        const [pref] = await db.select().from(pushPreferences).where(eq(pushPreferences.userId, userId));
        if (!pref?.reply) continue;
      } else {
        if (job.workId && !(await listWorks(db, userId)).some(w => w.workId === job.workId)) continue;
        const [flag] = await db.select().from(mobileControls).where(eq(mobileControls.platform, device.platform));
        const consent = (await getConsents(db, userId)).find(c => c.topic === "ad");
        if (!flag?.ads || consent?.action !== "allow" || consent.rev !== job.consentSeq ||
            adTime(now, job.key.startsWith("night:") && job.kind === "event", await hasConsent(db, userId, "night")) !== now)
          continue;
      }
      const binding = and(eq(pushDevices.family, job.family), eq(pushDevices.digest, device.hash),
        eq(pushDevices.userId, userId), eq(pushDevices.install, job.install));
      const [valid] = await db.select({ id: mobileSessions.id }).from(pushDevices)
        .innerJoin(mobileSessions, eq(pushDevices.family, mobileSessions.id))
        .innerJoin(mobileInstalls, eq(mobileInstalls.id, mobileSessions.install))
        .innerJoin(user, eq(user.id, mobileSessions.userId))
        .where(and(binding, eq(mobileInstalls.epoch, mobileSessions.epoch), isNull(mobileInstalls.disabledAt),
          isNull(mobileSessions.revokedAt), isNull(user.deletionRequestedAt), gt(mobileSessions.expiresAt, now),
          eq(mobileSessions.realm, "prod"), eq(user.id, userId)));
      if (!valid) continue;
      sending = true;
      result = await deliver(device.platform, auth, token, item);
      if (result === "sent") sent++;
      if (result === "invalid") await db.delete(pushDevices).where(binding);
    } catch {
      result = sending ? "uncertain" : "failed";
    } finally {
      if (["failed", "uncertain", "invalid"].includes(result)) console.error("[mobile/push]", result);
      await db.update(d).set({ state: result, outcomeAt: new Date() }).where(where);
    }
  }
  return sent;
}
