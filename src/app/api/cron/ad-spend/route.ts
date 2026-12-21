import { timingSafeEqual } from "node:crypto";
import { syncApi } from "@/lib/ads/spend-api";

export const maxDuration = 90;
export async function GET(req: Request) {
  const key = process.env.CRON_SECRET;
  const received = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + key);
  if (!key || received.length !== expected.length || !timingSafeEqual(received, expected))
    return new Response(null, { status: 401 });
  const statuses = await Promise.all((["meta", "tiktok"] as const).map(async channel => {
    const status = await syncApi(channel).catch(() => "storage");
    return { channel, status };
  }));
  const failed = statuses.some(r => !["ok", "empty", "unconfigured"].includes(r.status));
  return Response.json(statuses, { headers: { "Cache-Control": "no-store" }, status: failed ? 503 : 200 });
}
