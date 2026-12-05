import { nanoid } from "nanoid";
import { UPLOAD_IMAGE_TYPES, UPLOAD_MAX_BYTES } from "@/lib/config";
import { getCurrentUser } from "@/lib/session";
import { matchesImageSignature } from "@/lib/image-signature";
import { storage } from "@/lib/storage";
import { isSuspended } from "@/lib/moderation-options";
import { kstDay } from "@/lib/points";
import { allowFeature, rateLimitUsage, releaseRateLimit } from "@/lib/rate-limit";
import { toKb, uploadDailyLimitKb, uploadQuotaKey, uploadQuotaMessage } from "@/lib/upload-limits";
import { recordUploadReceipt, uploadAccountKindOf } from "@/lib/upload-quota";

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
  if (!matchesImageSignature(bytes, file.type)) {
    return Response.json({ error: "이미지 파일이 아닙니다" }, { status: 400 });
  }
  // 하루 총량은 KB 단위로 센다 (바이트로 세면 거절된 시도까지 쌓여 정수 범위를 넘을 수 있다). 제작자 계정은 한도가 크다.
  const quotaKey = uploadQuotaKey(current.id, kstDay());
  const kb = toKb(file.size);
  const limit = uploadDailyLimitKb(await uploadAccountKindOf(current));
  const used = await rateLimitUsage(quotaKey, 90_000, kb);
  if (used > limit) {
    await releaseRateLimit(quotaKey, kb);
    return Response.json({ error: uploadQuotaMessage(limit - (used - kb)) }, { status: 429 });
  }
  const key = `u/${current.id}/${nanoid(16)}.${EXT[file.type]}`;
  try {
    const { url } = await storage().put(key, bytes, file.type);
    // 같은 날 제작 화면에서 지우면 이 몫을 돌려준다 (lib/upload-quota.ts releaseUploads).
    await recordUploadReceipt(key, kb).catch((error) => console.error("[upload] 영수증 기록 실패", error));
    return Response.json({ url });
  } catch (error) {
    await releaseRateLimit(quotaKey, kb);
    throw error;
  }
}
