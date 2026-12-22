import "server-only";
import type { Character } from "@/db/schema";
import { matchesImageSignature } from "@/lib/image-signature";
import { publicGallery } from "@/lib/public-character";
import { storage, storageKeyOf } from "@/lib/storage";

type Work = Pick<Character, "creatorId" | "images" | "cast" | "coverImage" | "visibility" | "moderation" | "status" | "reviewStatus" | "isAdult">;
const maxBytes = 8 * 1024 * 1024;

/** 원본을 브라우저에서 흐리지 않는다. 서버에서 가로 2 × 세로 3칸의 색만 남긴다. */
export async function coverColors(bytes: Uint8Array) {
  if (bytes.length > maxBytes || !["jpeg", "png", "webp", "gif"].some(t => matchesImageSignature(bytes, "image/" + t))) return null;
  const { default: sharp } = await import("sharp");
  const rgb = await sharp(bytes, { limitInputPixels: 24_000_000 }).rotate()
    .resize(2, 3, { fit: "fill" }).toColourspace("srgb").removeAlpha().raw().toBuffer();
  return Array.from({ length: 6 }, (_, i) => "#" + rgb.subarray(i * 3, i * 3 + 3).toString("hex"));
}

// 같은 표지의 반복 조회는 색상값만 재사용한다. 작품 공개 여부와 차단은 매 요청마다 확인한다.
const palettes = new Map<string, Promise<string[] | null>>();

async function readColors(key: string) {
  const url = storage().url(key);
  if (url.startsWith("/files/")) {
    const file = await storage().get(key);
    return file && coverColors(file.bytes);
  }
  if (!url.startsWith("https://")) return null;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(1800), cache: "no-store" });
  const size = Number(res.headers.get("content-length"));
  if (!res.ok || !size || size > maxBytes) {
    await res.body?.cancel();
    return null;
  }
  return coverColors(new Uint8Array(await res.arrayBuffer()));
}

export async function lockedCover(work: Work) {
  if (!work.isAdult || work.status !== "published" || work.visibility !== "public" ||
      work.moderation !== "ok" || work.reviewStatus !== "approved") return null;
  const { coverUrl } = publicGallery(work);
  const key = coverUrl && storageKeyOf(coverUrl);
  if (!key || !(key.startsWith(`u/${work.creatorId}/`) || key.startsWith(`gen/${work.creatorId}/`))) return null;
  const hit = palettes.get(key);
  if (hit) return hit;
  const pending = readColors(key).catch(() => null);
  if (palettes.size >= 64) palettes.delete(palettes.keys().next().value!);
  palettes.set(key, pending);
  const colors = await pending;
  if (!colors) palettes.delete(key);
  return colors;
}
