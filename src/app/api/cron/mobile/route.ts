import { timingSafeEqual } from "node:crypto";
import { sweepLive, sweepLocal } from "@/lib/mobile/campaign";
import { trialAvailable } from "@/lib/mobile/auth/trial";
import { internalConfig } from "@/lib/mobile/environment";
import { sweepRevocations } from "@/lib/mobile/auth/revocations";
import { drainReviewInbox, drainStoreInbox } from "@/lib/store/inbox";
import { syncReviewPrices } from "@/lib/ai/review-pricing";
import { recoverMobileMedia } from "@/lib/access/media";
import { expireStaleGenerations } from "@/lib/chat/generation";
import { db, runReview } from "@/db";
import { reviewEnabled, reviewDb } from "@/lib/store/review";
import { pruneMobileAuth } from "@/lib/mobile/auth/session";
import { pruneIntents } from "@/lib/access/start";
import { deliveries } from "@/db/schema";
import { and, eq, lt } from "drizzle-orm";

export const maxDuration = 120;
export async function GET(request: Request) {
  const prod = process.env.NODE_ENV === "production";
  const secret = prod ? process.env.CRON_SECRET : process.env.MOBILE_CRON_SECRET;
  const token = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  const host = request.headers.get("host");
  if (!secret || secret.length < 16 || token.length !== expected.length || !timingSafeEqual(token, expected) ||
      (!prod && (host !== "localhost:3817" || !(await trialAvailable()))) ||
      (prod && !["areun.ai", "drip-chat.vercel.app", process.env.VERCEL_URL].includes(host ?? "")))
    return new Response(null, { status: 404 });
  const headers = { "cache-control": "private, no-store" };
  if (!prod) return Response.json(await sweepLocal(), { headers });
  const prelaunch = !!process.env.MOBILE_PRELAUNCH_CONFIG;
  if (!prelaunch && !process.env.MOBILE_CONFIG) return new Response(null, { status: 204, headers });
  const config = await internalConfig();
  if (config.realm !== "prod") return new Response(null, { status: 404 });
  const tasks = {
    store: () => drainStoreInbox(config),
    review: async () => {
      if (!reviewEnabled()) return;
      await runReview(await reviewDb(), async () => {
        await expireStaleGenerations();
        await recoverMobileMedia();
        await pruneMobileAuth(db);
        await pruneIntents(db);
      });
    },
    reviewStore: async () => {
      if (!prelaunch || !reviewEnabled() || !process.env.MOBILE_STORE_HMAC_KEY) return;
      await runReview(await reviewDb(), () => drainReviewInbox(config));
    },
    reviewPrices: async () => {
      if (process.env.MOBILE_REVIEW_AI_ENABLED !== "true" || !reviewEnabled()) return;
      await runReview(await reviewDb(), () => syncReviewPrices());
    },
    tokens: () => sweepRevocations(),
    turns: () => expireStaleGenerations(),
    media: () => recoverMobileMedia(),
    push: async () => {
      const stale = await db.update(deliveries).set({ state: "uncertain", outcomeAt: new Date() })
        .where(and(eq(deliveries.state, "reserved"), lt(deliveries.reservedAt, new Date(Date.now() - 300_000))))
        .returning({ id: deliveries.id });
      if (stale.length) console.error("[mobile/cron] push uncertain", stale.length);
      if (process.env.MOBILE_PUSH_ENABLED) await sweepLive();
    },
  };
  const entries = Object.entries(tasks).filter(([name]) =>
    !prelaunch || name === "review" || name === "reviewPrices" || name === "reviewStore",
  );
  const results = await Promise.allSettled(entries.map(([, run]) => run()));
  const failed = entries.filter((_, i) => results[i].status === "rejected").map(([name]) => name);
  if (failed.length) console.error("[mobile/cron]", failed);
  return Response.json({ failed }, { status: failed.length ? 503 : 200, headers });
}
