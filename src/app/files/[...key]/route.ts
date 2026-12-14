import { readLocalFile } from "@/lib/storage";

const TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  // 시드가 만든 SVG만 존재한다 (업로드 API는 SVG를 받지 않음)
  svg: "image/svg+xml",
};

/** 로컬 저장소(STORAGE_DRIVER=local)에 올린 파일을 내려준다. */
export async function GET(_req: Request, ctx: RouteContext<"/files/[...key]">) {
  const { key } = await ctx.params;
  const joined = key.join("/");
  try {
    const data = await readLocalFile(joined);
    const ext = joined.split(".").pop()?.toLowerCase() ?? "";
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
