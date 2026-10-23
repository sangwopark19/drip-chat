import "server-only";
import type { CharacterDetails, CharacterImage } from "@/db/schema";
import { parseAdultContentLevel } from "@/lib/adult-content";
import { COVER_LABEL, findEmotionImage } from "@/lib/chat-format";
import { looksUnderage, resolveImageModel } from "@/lib/images";
import { isSeedImagePath } from "@/lib/seed-images";
import { getAdultContentLevel, getSetting, getSettings } from "@/lib/settings";
import { readLocalFile } from "@/lib/storage";

/**
 * 대화방의 장면 이미지 설정. 성인 대화(성인 인증 + 성인 캐릭터)이고 성인 콘텐츠 수위가 노골적이며 관리자가 성인 장면 모델
 * (chatAdultImageModel)을 켜 두었으면 그 모델로 노골적 장면까지 그리고(explicit), 방에서 본문 장면 이미지를 켜면
 * 대화 모델이 답변 중 이미지 자리를 고르게 한다. 일반 수위면 성인 대화도 일반 장면 규칙을 따른다.
 * 미성년으로 보이는 캐릭터는 성인 캐릭터로 등록돼 있어도 일반 장면 규칙을 따른다.
 * 비상업(2차 창작) 캐릭터는 보너스 드립만 쓰고 이미지는 충전 드립만 쓰므로 장면 이미지를 만들지 않는다(model null).
 */
export async function resolveSceneImage(
  character: { isAdult: boolean; nonCommercial: boolean; description: string; systemPrompt: string; details: CharacterDetails },
  allowAdult: boolean,
) {
  if (character.nonCommercial) return { model: null, explicit: false };
  if (allowAdult && character.isAdult && !looksUnderage(character)) {
    const settings = await getSettings(["adultContentLevel", "chatAdultImageModel"]);
    const id = parseAdultContentLevel(settings.adultContentLevel) === "explicit" ? settings.chatAdultImageModel.trim() : "";
    const model = id ? await resolveImageModel(id) : null;
    // 꺼졌거나 지운 모델이면 resolveImageModel이 기본 모델을 돌려주므로 ID가 같을 때만 쓴다.
    if (model?.id === id) return { model, explicit: true };
  }
  return { model: await resolveSceneImageModel(allowAdult), explicit: false };
}

/**
 * 대화 중 장면 이미지에 쓸 이미지 모델. 관리자 설정(chatImageModel) → 기본 이미지 모델 순.
 * 성인 전용 모델은 성인 대화(성인 인증 + 성인 캐릭터)이고 성인 콘텐츠 수위가 노골적일 때만 쓴다.
 */
export async function resolveSceneImageModel(allowAdult: boolean) {
  const configured = (await getSetting("chatImageModel")) || null;
  const model = await resolveImageModel(configured);
  if (!model?.allowsAdult) return model;
  if (allowAdult && (await getAdultContentLevel()) === "explicit") return model;
  const fallback = await resolveImageModel(null);
  return fallback && !fallback.allowsAdult ? fallback : null;
}

/** 참조 편집 모델 (관리자 설정 순서대로, 앞 모델이 검열되면 다음 모델). 비어 있으면 참조 없이 그린다. */
export async function sceneEditModels() {
  const [primary, fallback] = await Promise.all([getSetting("chatImageEditModel"), getSetting("chatImageEditFallback")]);
  if (!primary.trim()) return [];
  return [...new Set([primary.trim(), fallback.trim()].filter(Boolean))];
}

/**
 * 참조 편집으로 그릴 때의 장면 이미지 정가(chatImageEditCost). 성인 장면(explicit)이거나 참조 그림·편집 모델이 없으면
 * null이라 장면 이미지 모델 가격을 쓴다. 화면 표시(대화방)와 차감(장면 이미지 라우트)이 같은 규칙을 쓰게 한다.
 */
export async function referenceEditCost(character: { images: CharacterImage[] }, explicit: boolean) {
  if (explicit || !pickReferenceImage(character.images)) return null;
  if (!(await sceneEditModels()).length) return null;
  return getSetting("chatImageEditCost");
}

/**
 * 장면 이미지의 참조로 쓸 캐릭터 그림. 제목 글자가 든 표지와 비공개 에셋은 쓰지 않는다.
 * 대표 모습인 `기본` → 답변 감정에 맞는 그림 → 첫 그림 순.
 */
export function pickReferenceImage(images: CharacterImage[], emotion?: string) {
  const usable = images.filter((i) => i.url && !i.hidden && i.emotion.trim() !== COVER_LABEL);
  return usable.find((i) => i.emotion.trim() === "기본") ?? findEmotionImage(usable, emotion) ?? usable[0] ?? null;
}

const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;

/** 서버가 읽어도 되는 저장소 주소 (제작자가 넣은 임의 외부 주소는 읽지 않는다) */
function storageBases() {
  const bases: string[] = [];
  const s3 = (process.env.S3_PUBLIC_URL ?? "").replace(/\/$/, "");
  if (s3) bases.push(`${s3}/`);
  const supabase = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  if (supabase) bases.push(`${supabase}/storage/v1/object/public/${process.env.SUPABASE_STORAGE_BUCKET ?? "uploads"}/`);
  return bases;
}

/**
 * 참조 그림 바이트를 읽는다. 로컬 업로드(/files/)는 디스크에서, 시드 정적 파일(/seed/)은 이 사이트에서,
 * 저장소 공개 주소는 그대로 받는다. 이 사이트의 다른 경로는 읽지 않는다. 읽을 수 없으면 null (참조 없이 그린다).
 */
export async function loadReferenceImage(url: string, origin: string): Promise<Uint8Array | null> {
  try {
    if (url.startsWith("/files/")) {
      const bytes = await readLocalFile(decodeURIComponent(url.slice("/files/".length)));
      return bytes.length <= MAX_REFERENCE_BYTES ? new Uint8Array(bytes) : null;
    }
    const sitePath = isSeedImagePath(url);
    if (!sitePath && !storageBases().some((b) => url.startsWith(b))) return null;
    const res = await fetch(sitePath ? new URL(url, origin) : url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length && bytes.length <= MAX_REFERENCE_BYTES ? bytes : null;
  } catch (err) {
    console.error("[scene-image] 참조 그림을 읽지 못했어요", err);
    return null;
  }
}
