import { db } from "@/db";
import { coverId, webCover } from "@/lib/access/covers";
import { getCurrentUser } from "@/lib/session";
import { isSuspended } from "@/lib/moderation-options";

export async function GET(_request: Request, ctx: { params: Promise<{ file: string }> }) {
  const id = coverId("/files/mobile-cover/" + (await ctx.params).file);
  if (!id) return new Response(null, { status: 404 });
  const current = await getCurrentUser();
  if (current && isSuspended(current)) return new Response(null, { status: 404 });
  return webCover(db, id, current);
}
