import { z } from "zod";
import { applyAppleEvent, readAppleEvent } from "@/lib/mobile/auth/apple-events";
import { internalConfig } from "@/lib/mobile/environment";

const envelope = z.object({ payload: z.string().min(10).max(16384) });

export async function POST(request: Request) {
  const respond = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });
  const client = process.env.APPLE_CLIENT_ID;
  if (
    request.headers.get("host") !== "areun.ai" ||
    process.env.NODE_ENV !== "production" ||
    !client ||
    process.env.MOBILE_AUTH_ENABLED !== "true" ||
    new URL(request.url).search
  )
    return respond(404);
  if (
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    Number(request.headers.get("content-length")) > 20_480
  )
    return respond(400);
  let validated;
  try {
    const reader = request.body?.getReader();
    if (!reader) return respond(400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 20_480) {
        await reader.cancel();
        return respond(413);
      }
      chunks.push(chunk.value);
    }
    const { payload } = envelope.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    validated = await readAppleEvent(payload, client);
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error && typeof error === "object" && "code" in error && error.code === "ERR_JWKS_TIMEOUT")
    )
      return respond(503);
    return respond(400);
  }
  try {
    if ((await internalConfig()).realm !== "prod") return respond(404);
    await applyAppleEvent(validated);
    return respond(200);
  } catch {
    console.error("[oauth] Apple 로그인 통지 반영 실패");
    return respond(503);
  }
}
