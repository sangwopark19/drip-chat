import { loadPoster } from "@/lib/poster-thumbnail";

export async function GET(request: Request, context: RouteContext<"/api/posters/[owner]/[file]">) {
  const { owner, file } = await context.params;
  const thumb = !new URL(request.url).search && await loadPoster(owner + "/" + file).catch(() => null);
  if (!thumb) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(thumb), { headers: {
    "Content-Type": "image/webp",
    "Cache-Control": "public, max-age=900, s-maxage=3600",
    "X-Content-Type-Options": "nosniff",
  } });
}
