import "server-only";
import { embedAiImageMetadata, hasAiImageMetadata } from "@/lib/ai-image-metadata";
import { UPLOAD_MAX_BYTES } from "@/lib/config";
import { matchesImageSignature } from "@/lib/image-signature";
import { isPosterPath } from "@/lib/poster-url";
import { storage } from "@/lib/storage";

/** 목록용 미리보기는 저장소의 공개 업로드 영역만 사용한다. 인증된 다운로드나 로컬 파일을 사용하지 않는다. */
export function uploadPrefix() {
  if (process.env.STORAGE_DRIVER !== "supabase" && process.env.STORAGE_DRIVER !== "s3") return null;
  const prefix = storage().url("u/");
  return prefix.startsWith("https://") ? prefix : null;
}

export async function posterThumbnail(bytes: Uint8Array) {
  if (bytes.length > UPLOAD_MAX_BYTES || !["jpeg", "png", "webp", "gif"].some(t => matchesImageSignature(bytes, "image/" + t))) return null;
  // GIF·움직이는 WebP는 첫 프레임만. 작품 상세에서 원본을 그대로 연다.
  const { default: sharp } = await import("sharp");
  const thumb = await sharp(bytes, { pages: 1, limitInputPixels: 24_000_000 }).rotate()
    .resize(384, 512, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80, effort: 3 }).toBuffer();
  return hasAiImageMetadata(bytes) ? embedAiImageMetadata(thumb) : thumb;
}

async function fetchPoster(url: string) {
  const res = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4500) });
  const size = Number(res.headers.get("content-length"));
  if (!res.ok || !size || size > UPLOAD_MAX_BYTES) {
    await res.body?.cancel();
    return null;
  }
  return posterThumbnail(new Uint8Array(await res.arrayBuffer()));
}

// CDN에 아직 없는 같은 그림을 여러 목록이 동시에 요청해도 한 번만 변환한다.
const requests = new Map<string, Promise<Uint8Array | null>>();
export async function loadPoster(path: string) {
  const prefix = uploadPrefix();
  if (!prefix || !isPosterPath(path)) return null;
  const url = prefix + path;
  const hit = requests.get(url);
  if (hit) return hit;
  const task = fetchPoster(url).finally(() => requests.delete(url));
  requests.set(url, task);
  return task;
}
