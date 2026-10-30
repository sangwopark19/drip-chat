import { UPLOAD_IMAGE_TYPES, UPLOAD_MAX_BYTES } from "@/lib/config";

export const IMAGE_ACCEPT = UPLOAD_IMAGE_TYPES.join(",");

/** 업로드 전에 형식·용량을 미리 확인한다 (서버에서도 다시 검사). 문구는 투킷과 같다 */
export function imageFileError(file: File) {
  if (!(UPLOAD_IMAGE_TYPES as readonly string[]).includes(file.type)) return "PNG, JPG, WebP, GIF 파일만 올릴 수 있어요";
  if (file.size > UPLOAD_MAX_BYTES) return `용량이 ${Math.round(UPLOAD_MAX_BYTES / 1024 / 1024)}MB 이하인 이미지만 올릴 수 있어요`;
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
