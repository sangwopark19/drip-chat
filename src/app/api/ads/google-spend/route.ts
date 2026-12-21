import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { adCostSyncs } from "@/db/schema";
import { digest } from "@/lib/ads/google-script";
import { saveReport, validSpend } from "@/lib/ads/spend-store";

export async function POST(req: Request) {
  const key = req.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!key) return new Response(null, { status: 401 });
  const [row] = await db.select({ hash: adCostSyncs.scriptKeyHash }).from(adCostSyncs)
    .where(eq(adCostSyncs.channel, "youtube"));
  const hash = digest(key);
  if (!row?.hash || !timingSafeEqual(Buffer.from(hash), Buffer.from(row.hash))) return new Response(null, { status: 401 });
  const input = await req.json().catch(() => null);
  if (!Number.isSafeInteger(input?.at) || Math.abs(input.at - Date.now()) > 600_000 || !Array.isArray(input.rows))
    return new Response(null, { status: 400 });
  const at = new Date(input.at);
  const rows = validSpend("youtube", input.rows, at, 8);
  if (!rows && input.rows.length) return new Response(null, { status: 400 });
  await saveReport("youtube", "script", rows ? { rows } : { issue: "empty" }, at, undefined, hash);
  return Response.json({ ok: true });
}
