import { getFeedbackFile } from "@/lib/feedback/data";
import { getCurrentUser } from "@/lib/session";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(request: Request, context: RouteContext<"/api/feedback/files/[id]">) {
  const me = await getCurrentUser();
  const { id } = await context.params;
  const file = me && await getFeedbackFile(me, id);
  if (!file) return new Response(null, { status: 404, headers: privateHeaders });
  const inline = file.contentType.startsWith("image/") && !new URL(request.url).searchParams.has("download");
  const encoded = encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      ...privateHeaders,
      "Content-Type": inline ? file.contentType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="feedback-file"; filename*=UTF-8''${encoded}`,
    },
  });
}
