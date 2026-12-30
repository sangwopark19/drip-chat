import "server-only";
import { mainSpeakerName } from "@/lib/ai/prompt";
import { resolveCastSpeaker, type ResolvedSpeaker } from "@/lib/cast-format";
import { openingReplies, publicScene } from "@/lib/opening-scene";
import { publicGallery } from "@/lib/public-character";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { GUEST_TEXT_MAX, guestName, guestScenario, isScene } from "./scenes";

const SUGGESTIONS = 3;

/**
 * 대화 첫 화면의 그림. 체험방과 회원 대화방이 같은 그림을 쓴다. cover는 PC에서 대화 왼쪽에 붙는 표지다.
 * 첫 화면은 글이 그림 아랫단에 겹친다. 제목을 박은 표지 대신 주인공의 다른 공개 그림(art)을 쓰고, 없으면 표지를 쓴다.
 */
export function stageArt(character: CharacterWithMeta) {
  const { visibleImages, coverUrl } = publicGallery(character);
  return {
    cover: coverUrl, art: visibleImages.find(i => i.url !== coverUrl && !i.castId)?.url ?? coverUrl,
    /** 작품 이름이 말하는 인물의 이름인지. 시뮬레이션은 작품 제목일 수 있어 '○○에게'로 부르지 않는다. */
    speaks: Boolean(mainSpeakerName(character)),
  };
}

/**
 * 체험 화면에 보낼 작품과 시작 장면. 상세 화면과 같은 공개 조각만 넘기고, 제작자가 준비한 첫 답장은 대화방처럼 함께 보여 준다.
 * 광고 도입은 화면이 직접 갖고 있어 장면을 넘기지 않는다 (components/chat/guest-entry.ts).
 */
export function trialStage(character: CharacterWithMeta, scene: string) {
  const { visibleImages, coverUrl } = publicGallery(character);
  const image = visibleImages.find(i => i.id === character.images[0]?.id);
  const main: ResolvedSpeaker = { name: character.name, imageUrl: image?.url ?? coverUrl ?? undefined, imageFace: image?.face };
  const names = { user: guestName(scene), char: character.name };
  const scenario = isScene(scene) ? null : guestScenario(character, scene);
  const { art, speaks } = stageArt(character);
  return {
    id: character.id, name: character.name, cover: coverUrl, art: isScene(scene) ? coverUrl : art, main, speaks,
    faces: character.cast.filter(m => !m.hideOnProfile).map(m => resolveCastSpeaker(m.name, character.cast, visibleImages)),
    opening: scenario && publicScene(scenario, names, character.cast, character.images),
    suggestions: scenario ? openingReplies(scenario, names, character.images, GUEST_TEXT_MAX).slice(0, SUGGESTIONS) : [],
  };
}
