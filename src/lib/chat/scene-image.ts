import "server-only";
import type { CharacterImage } from "@/db/schema";
import { COVER_LABEL, findEmotionImage } from "@/lib/chat-format";
import { resolveImageModel } from "@/lib/images";
import { getSetting } from "@/lib/settings";
import { readLocalFile } from "@/lib/storage";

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

/** 참조 편집 모델 (관리자 설정 순서대로, 앞 모델이 검열되면 다음 모델). 비어 있으면 참조 없이 그린다. */
export async function sceneEditModels() {
  const [primary, fallback] = await Promise.all([getSetting("chatImageEditModel"), getSetting("chatImageEditFallback")]);
  if (!primary.trim()) return [];
  return [...new Set([primary.trim(), fallback.trim()].filter(Boolean))];
}

/**
 * 참조 편집으로 그릴 때의 장면 이미지 정가(chatImageEditCost). 참조 그림·편집 모델이 없으면
 * null이라 장면 이미지 모델 가격을 쓴다. 화면 표시(대화방)와 차감(장면 이미지 라우트)이 같은 규칙을 쓰게 한다.
 */
export async function referenceEditCost(character: { images: CharacterImage[] }) {
  if (!pickReferenceImage(character.images)) return null;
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
 * 참조 그림 바이트를 읽는다. 로컬 업로드(/files/)는 디스크에서, 정적 파일(/seed/ 등)은 이 사이트에서,
 * 저장소 공개 주소는 그대로 받는다. 읽을 수 없으면 null (참조 없이 그린다).
 */
export async function loadReferenceImage(url: string, origin: string): Promise<Uint8Array | null> {
  try {
    if (url.startsWith("/files/")) {
      const bytes = await readLocalFile(decodeURIComponent(url.slice("/files/".length)));
      return bytes.length <= MAX_REFERENCE_BYTES ? new Uint8Array(bytes) : null;
    }
    const sitePath = url.startsWith("/") && !url.startsWith("//");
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
