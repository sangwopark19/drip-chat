import { nanoid } from "nanoid";
import { UPLOAD_DAILY_BYTES, UPLOAD_IMAGE_TYPES, UPLOAD_MAX_BYTES } from "@/lib/config";
import { getCurrentUser } from "@/lib/session";
import { storage } from "@/lib/storage";
import { isSuspended } from "@/lib/moderation-options";
import { kstDay } from "@/lib/points";
import { allowFeature, rateLimit, releaseRateLimit } from "@/lib/rate-limit";

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** 이미지 업로드: 로그인 사용자만, 형식·용량을 서버에서 다시 검사한다. */
export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return Response.json({ error: "로그인이 필요합니다" }, { status: 401 });
  if (isSuspended(current)) return Response.json({ error: "이용이 정지된 계정이에요" }, { status: 403 });
  if (!(await allowFeature(current.id, "upload"))) {
    return Response.json({ error: "업로드를 너무 자주 하고 있어요. 잠시 후 다시 시도해 주세요" }, { status: 429 });
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "파일이 없습니다" }, { status: 400 });
  if (!(UPLOAD_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return Response.json({ error: "PNG, JPG, WebP, GIF 이미지만 올릴 수 있어요" }, { status: 400 });
  }
  if (file.size > UPLOAD_MAX_BYTES) {
    return Response.json({ error: "5MB 이하 이미지만 올릴 수 있어요" }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!matchesSignature(bytes, file.type)) {
    return Response.json({ error: "이미지 파일이 아닙니다" }, { status: 400 });
  }
  // 하루 총량은 KB 단위로 센다 (바이트로 세면 거절된 시도까지 쌓여 정수 범위를 넘을 수 있다).
  const quotaKey = `upload-kb:${current.id}:${kstDay()}`;
  const kb = Math.ceil(file.size / 1024);
  if (!(await rateLimit(quotaKey, Math.floor(UPLOAD_DAILY_BYTES / 1024), 90_000, kb))) {
    await releaseRateLimit(quotaKey, kb);
    return Response.json({ error: "오늘 올릴 수 있는 용량을 다 썼어요. 내일 다시 시도해 주세요" }, { status: 429 });
  }
  const key = `u/${current.id}/${nanoid(16)}.${EXT[file.type]}`;
  try {
    const { url } = await storage().put(key, bytes, file.type);
    return Response.json({ url });
  } catch (error) {
    await releaseRateLimit(quotaKey, kb);
    throw error;
  }
}

/** 확장자·MIME 위조를 막기 위해 매직 바이트를 확인한다. */
function matchesSignature(b: Uint8Array, type: string) {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  switch (type) {
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/gif":
      return starts(0x47, 0x49, 0x46, 0x38);
    case "image/webp":
      return starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
    default:
      return false;
  }
}
