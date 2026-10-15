import "server-only";
import { resolveImageModel } from "@/lib/images";
import { getSetting } from "@/lib/settings";

/**
 * 대화 중 장면 이미지에 쓸 이미지 모델. 관리자 설정(chatImageModel) → 기본 이미지 모델 순.
 * 성인 전용 모델은 성인 대화(성인 인증 + 성인 캐릭터)에서만 쓴다.
 */
export async function resolveSceneImageModel(allowAdult: boolean) {
  const configured = (await getSetting("chatImageModel")) || null;
  const model = await resolveImageModel(configured);
  if (model && model.allowsAdult && !allowAdult) {
    const fallback = await resolveImageModel(null);
    return fallback && (!fallback.allowsAdult || allowAdult) ? fallback : null;
  }
  return model;
}
