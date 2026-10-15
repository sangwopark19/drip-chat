import { UPLOAD_IMAGE_TYPES, UPLOAD_MAX_BYTES } from "@/lib/config";
import { DRAFT_LIMITS } from "@/lib/validation/character";

export const IMAGE_ACCEPT = UPLOAD_IMAGE_TYPES.join(",");

/** 업로드 전에 형식·용량을 미리 확인한다 (서버에서도 다시 검사). */
export function imageFileError(file: File) {
  if (!(UPLOAD_IMAGE_TYPES as readonly string[]).includes(file.type)) return "PNG, JPG, WebP, GIF 이미지만 올릴 수 있어요";
  if (file.size > UPLOAD_MAX_BYTES) return `${Math.round(UPLOAD_MAX_BYTES / 1024 / 1024)}MB 이하 이미지만 올릴 수 있어요`;
  return null;
}

/** POST /api/upload → 저장된 이미지 주소 */
export async function uploadImage(file: File): Promise<string> {
  const precheck = imageFileError(file);
  if (precheck) throw new Error(precheck);
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as { url?: unknown; error?: unknown };
  if (!res.ok || typeof data.url !== "string") {
    throw new Error(typeof data.error === "string" ? data.error : "이미지를 올리지 못했어요");
  }
  return data.url;
}

/** 파일 이름에서 감정 라벨 기본값을 만든다. 예: "웃음.png" → "웃음" */
export function emotionFromFileName(name: string) {
  const base = name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
  return base.slice(0, DRAFT_LIMITS.emotion) || "기본";
}
