import { createHash, timingSafeEqual } from "node:crypto";
import { feedRangeError, marketingDaily } from "@/lib/marketing-feed";

export const maxDuration = 60;

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * 마케팅 일 집계(lib/marketing-feed.ts): GET /api/marketing/daily?from=YYYY-MM-DD&to=YYYY-MM-DD
 * 사내 마케팅 판이 Authorization: Bearer <MARKETING_FEED_SECRET>으로 부른다. 비밀값이 없으면 닫혀 있다.
 * 날짜(한국 시간) × 유입 코드의 숫자만 내고 사람 단위 정보는 내지 않는다.
 */
export async function GET(req: Request) {
  const secret = process.env.MARKETING_FEED_SECRET;
  const given = req.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const params = new URL(req.url).searchParams;
  const from = params.get("from");
  const to = params.get("to");
  const error = feedRangeError(from, to);
  if (error) return Response.json({ error }, { status: 400 });
  const rows = await marketingDaily(from!, to!);
  return Response.json({ rows }, { headers: { "cache-control": "no-store" } });
}
