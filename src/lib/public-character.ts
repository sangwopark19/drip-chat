import type { CastMember, CharacterImage, StartingScenario } from "@/db/schema";
import { publicImages } from "@/lib/intro-design";
import { publicCast, type SpeakerRoster } from "@/lib/cast-format";
import { characterCoverUrl, publicText } from "@/lib/character-intro";
import { fillPlaceholders } from "@/lib/chat-format";
import { chatPlainText } from "@/lib/chat-preview";

export function publicGallery(character: { images: CharacterImage[]; coverImage?: string | null }) {
  const visibleImages = publicImages(character.images).map(({ id, url, emotion, castId }) => ({ id, url, emotion, castId }));
  const hiddenCount = character.images.length - visibleImages.length;
  // 목록 썸네일을 따로 넣었으면 갤러리 맨 앞에 둔다: 목록에서 누른 그림이 상세 첫 화면에도 그대로 보이게.
  const coverUrl = characterCoverUrl({ images: visibleImages, coverImage: character.images.some(i => i.hidden && i.url === character.coverImage) ? null : character.coverImage });
  const galleryImages = character.coverImage && coverUrl
    ? [visibleImages.find((img) => img.url === coverUrl) ?? { id: "cover", url: coverUrl, emotion: "썸네일" },
       ...visibleImages.filter((img) => img.url !== coverUrl)]
    : visibleImages;
  return { visibleImages, hiddenCount, galleryImages, coverUrl };
}

export function publicRoles(cast: CastMember[], name: string) {
  return publicCast(cast).map((m) => ({ ...m, role: publicText(m.role, name) }));
}

/** 시작 설정 카드의 요약: 날짜·장소와 첫 상황(없으면 첫 대사) 앞부분. 화면과 같은 규칙으로 이름 자리를 채우고 마크다운·태그를 걷어 낸다 */
export function scenarioCard(s: StartingScenario, index: number, names: { user: string; char: string }, cast: SpeakerRoster) {
  const plain = (text: string) => chatPlainText(text, { names, cast, characterName: names.char }).replace(/\s+/g, " ").trim();
  const preview = (plain(s.situation) || plain(s.firstMessage)).slice(0, 160);
  return {
    id: s.id,
    title: fillPlaceholders(s.title.trim(), names) || `시작 상황 ${index + 1}`,
    meta: [s.date, s.location].filter(Boolean).map((t) => fillPlaceholders(t, names)).join(" · "),
    ...(s.recommendedPersonas?.length ? { recommendedPersonas: s.recommendedPersonas } : {}),
    preview,
  };
}
