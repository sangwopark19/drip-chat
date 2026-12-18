import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { publicImages } from "@/lib/intro-design";
import { publicCast, type SpeakerRoster } from "@/lib/cast-format";
import { characterCoverUrl, publicText } from "@/lib/character-intro";
import { fillPlaceholders } from "@/lib/chat-format";
import { chatPlainText } from "@/lib/chat-preview";

export function profileImages(images: CharacterImage[], cast: CastMember[] = []) {
  const publicList = publicImages(images);
  const omitted = cast.filter(m => m.hideOnProfile);
  const ids = new Set(omitted.map(m => m.id));
  const faces = new Set(omitted.map(m => m.imageId).filter(Boolean));
  // 숨긴 인물의 얼굴·분류·감정명은 자동으로 소개에 싣지 않는다. 명시적으로 지정한 표지는 별도다.
  const excluded = new Set(images.filter(img => faces.has(img.id) || img.castId && ids.has(img.castId)).map(i => i.url));
  const visibleImages = publicList
    .filter(img => img === images[0] || !excluded.has(img.url))
    .map(({ id, url, emotion, castId, face }) => ({ id, url, emotion, castId: castId && ids.has(castId) ? undefined : castId, ...(face && { face }) }));
  return { visibleImages, hiddenCount: images.length - publicList.length };
}

export function publicGallery(character: { images: CharacterImage[]; coverImage?: string | null; cast?: CastMember[] }) {
  const { visibleImages, hiddenCount } = profileImages(character.images, character.cast);
  // 목록 썸네일을 따로 넣었으면 갤러리 맨 앞에 둔다: 목록에서 누른 그림이 상세 첫 화면에도 그대로 보이게.
  const coverUrl = characterCoverUrl({ images: visibleImages, coverImage: character.images.some(i => i.hidden && i.url === character.coverImage) ? null : character.coverImage });
  const galleryImages = character.coverImage && coverUrl
    ? [visibleImages.find((img) => img.url === coverUrl) ?? { id: "cover", url: coverUrl, emotion: "썸네일" },
       ...visibleImages.filter((img) => img.url !== coverUrl)]
    : visibleImages;
  return { visibleImages, hiddenCount, galleryImages, coverUrl };
}

export function publicRoles(cast: CastMember[], name: string, visible: { id: string }[]) {
  const ids = new Set(visible.map(i => i.id));
  return publicCast(cast).map(({ imageId, ...m }) => ({ ...m, role: publicText(m.role, name), ...(imageId && ids.has(imageId) && { imageId }) }));
}

/** 시작 설정 카드의 요약: 날짜·장소와 첫 상황(없으면 첫 대사) 앞부분. 화면과 같은 규칙으로 이름 자리를 채우고 마크다운·태그를 걷어 낸다 */
export function scenarioCard(s: StartingScenario, index: number, names: { user: string; char: string }, cast: SpeakerRoster) {
  const plain = (text: string) => chatPlainText(text, { names, cast, characterName: names.char }).replace(/\s+/g, " ").trim();
  const source = plain(s.situation) || plain(s.firstMessage);
  const preview = source.length > 240 ? source.slice(0, 239).trimEnd() + "…" : source;
  return {
    id: s.id,
    title: fillPlaceholders(s.title.trim(), names) || `시작 상황 ${index + 1}`,
    meta: [s.date, s.location].filter(Boolean).map((t) => fillPlaceholders(t, names)).join(" · "),
    ...(s.recommendedPersonas?.length ? { recommendedPersonas: s.recommendedPersonas } : {}),
    preview,
  };
}
