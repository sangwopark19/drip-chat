import "server-only";
import { mainSpeakerName } from "@/lib/ai/prompt";
import { resolveCastSpeaker, type ResolvedSpeaker } from "@/lib/cast-format";
import { fillPlaceholders } from "@/lib/chat-format";
import { publicAssetText } from "@/lib/intro-design";
import { publicScene } from "@/lib/opening-scene";
import { publicGallery } from "@/lib/public-character";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { GUEST_TEXT_MAX, guestName, guestScenario, isScene } from "./scenes";

const SUGGESTIONS = 4;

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
  return {
    id: character.id, name: character.name, creator: character.creator.name, cover: coverUrl, main,
    /** 작품 이름이 말하는 인물의 이름인지. 시뮬레이션은 작품 제목일 수 있어 '○○에게'로 부르지 않는다. */
    speaks: Boolean(mainSpeakerName(character)),
    faces: character.cast.filter(m => !m.hideOnProfile).map(m => resolveCastSpeaker(m.name, character.cast, visibleImages)),
    opening: scenario && publicScene(scenario, names, character.cast, character.images),
    suggestions: (scenario?.replySuggestions ?? []).map(text => publicAssetText(fillPlaceholders(text, names), character.images).trim())
      .filter(text => text && text.length <= GUEST_TEXT_MAX).slice(0, SUGGESTIONS),
  };
}
