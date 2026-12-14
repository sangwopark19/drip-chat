import { UPLOAD_IMAGE_TYPES, UPLOAD_MAX_BYTES } from "@/lib/config";
import {
  COMPRESS_QUALITY,
  compressionPlan,
  encodeCandidates,
  isAnimatedImage,
  isCompressibleType,
  keepCompressed,
  renameForType,
} from "@/lib/image-compress";

export const IMAGE_ACCEPT = UPLOAD_IMAGE_TYPES.join(",");

/** 업로드 전에 형식을 미리 확인한다 (서버에서도 다시 검사). 문구는 투킷과 같다 */
export function imageTypeError(file: File) {
  if (!(UPLOAD_IMAGE_TYPES as readonly string[]).includes(file.type)) return "PNG, JPG, WebP, GIF 파일만 올릴 수 있어요";
  return null;
}

/** 업로드 전에 형식·용량을 미리 확인한다 (서버에서도 다시 검사). 문구는 투킷과 같다 */
export function imageFileError(file: File) {
  const typeError = imageTypeError(file);
  if (typeError) return typeError;
  if (file.size > UPLOAD_MAX_BYTES) return `용량이 ${Math.round(UPLOAD_MAX_BYTES / 1024 / 1024)}MB 이하인 이미지만 올릴 수 있어요`;
  return null;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, COMPRESS_QUALITY));
}

/** 그린 그림에 투명한 픽셀이 있는지 */
function hasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/**
 * 큰 사진을 올리기 전에 줄인다 (lib/image-compress.ts 규칙). 줄일 수 없거나 더 커지면 원본을 그대로 돌려준다.
 * 다시 그리면 EXIF(촬영 위치 등)도 빠진다.
 */
export async function compressImage(file: File): Promise<File> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function" || !isCompressibleType(file.type)) return file;
  try {
    const head = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
    // 앞부분만으로 모르면(메타데이터가 긴 PNG) 파일 전체로 다시 보고, 그래도 모르면 움직이는 그림일 수 있어 원본을 둔다.
    const animated = isAnimatedImage(head, file.type) ?? isAnimatedImage(new Uint8Array(await file.arrayBuffer()), file.type) ?? true;
    if (animated) return file;
    const bitmap = await createImageBitmap(file);
    try {
      const plan = compressionPlan({ type: file.type, size: file.size, width: bitmap.width, height: bitmap.height });
      if (!plan) return file;
      const canvas = document.createElement("canvas");
      canvas.width = plan.width;
      canvas.height = plan.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, plan.width, plan.height);
      let blob = await canvasBlob(canvas, "image/webp");
      // WebP를 만들지 못하는 브라우저는 PNG를 돌려준다. 그때는 투명 여부로 JPEG·PNG를 고른다.
      if (blob?.type !== "image/webp") {
        const alpha = file.type !== "image/jpeg" && hasTransparency(ctx, plan.width, plan.height);
        const fallback = encodeCandidates(alpha)[1];
        blob = await canvasBlob(canvas, fallback);
        if (blob?.type !== fallback) return file;
      }
      if (!blob || !keepCompressed(file.size, blob.size)) return file;
      return new File([blob], renameForType(file.name, blob.type), { type: blob.type, lastModified: file.lastModified });
    } finally {
      bitmap.close();
    }
  } catch {
    // 브라우저가 읽지 못하는 이미지는 서버 검사에 맡긴다.
    return file;
  }
}

/** POST /api/upload → 저장된 이미지 주소. 큰 JPEG·PNG·WebP는 먼저 줄인다 */
export async function uploadImage(file: File): Promise<string> {
  const typeError = imageTypeError(file);
  if (typeError) throw new Error(typeError);
  const prepared = await compressImage(file);
  const precheck = imageFileError(prepared);
  if (precheck) throw new Error(precheck);
  const form = new FormData();
  // 원본 파일명은 기기 안에서만 상황 후보로 쓴다. 저장소 키는 서버에서 MIME 유형으로 만든다.
  form.append("file", prepared, "image." + prepared.type.split("/")[1]);
  const res = await fetch("/api/upload", { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as { url?: unknown; error?: unknown };
  if (!res.ok || typeof data.url !== "string") {
    throw new Error(typeof data.error === "string" ? data.error : "이미지를 올리지 못했어요");
  }
  return data.url;
}
