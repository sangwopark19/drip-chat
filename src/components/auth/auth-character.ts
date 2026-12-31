import "server-only";
import { guestResumeId, sceneStart } from "@/lib/guest/scenes";
import { guestWork } from "@/lib/guest/store";
import { chatReturnPath, readChatStart } from "@/lib/chat/start-intent";
import { publicGallery } from "@/lib/public-character";
import { publicIntroText, publicText } from "@/lib/character-intro";
import type { FaceFrame } from "@/lib/face-frame";
import { openingLine } from "@/lib/home-quote";
import { publicScenario } from "@/lib/opening-scene";
import { publicAssetText } from "@/lib/intro-design";
import { characterAccess, getCharacter } from "@/lib/queries/characters";
import { publicInviter, shareKey } from "@/lib/queries/scene-share";
import { publicWorkId, type PublicSelection } from "./auth-entry";
import { nextTarget } from "./next-target";

/** 로그인·가입 화면에 '이 캐릭터와 이어서 대화한다'로 보여 줄 정보 */
export type AuthCharacter = {
  id: string;
  name: string;
  imageUrl: string | null;
  /** 대화방 머리줄과 같은 얼굴 */
  face: { src: string | null; frame?: FaceFrame };
  quote: string | null;
  pairing: string;
  isOfficial: boolean;
  publicWorkId?: string;
  publicScene?: number;
  selection?: PublicSelection;
  recommended?: string | null;
  resumedChatPath?: string;
  resumedDetailPath?: string;
  creatorName: string;
  /** 대화 시작 표로 왔을 때 고른 시작 설정 이름 */
  scenarioTitle: string | null;
  /** 시작 설정 선택, 작품 상세 동작, 비회원 대화 복귀를 구분한다. */
  intent: "chat" | "character" | "guest";
};

/**
 * next가 가리키는 캐릭터를 비로그인 방문자 기준으로 읽는다. 로그인 전에도 상세 화면에서 볼 수 있는 캐릭터만 돌려주고
 * (비공개·심사 중·성인 캐릭터는 null), 공개 표지와 선택한 장면을 상세 화면과 같은 기준으로 고른다.
 */
export async function authCharacter(next: string, scene?: string | string[], key?: unknown, invite?: unknown): Promise<AuthCharacter | null> {
  const resumeId = guestResumeId(next);
  const guest = resumeId ? await guestWork(resumeId) : null;
  const target = nextTarget(guest ? "/character/" + guest.characterId : next);
  if (!target) return null;
  const start = target.kind === "chat-start" ? await readChatStart(target.ticket) : null;
  const characterId = target.kind === "chat-start" ? start?.characterId : target.characterId;
  if (!characterId) return null;
  const character = await getCharacter(characterId);
  if (!character || characterAccess(character, null) !== "ok") return null;

  const scenarios = character.scenarios.map(s => publicScenario(s, character.images));
  // Chrome에서 같은 공개 장면을 열 때도 현재 노출 조건을 다시 검사하고 이 브라우저용 대화 시작 표를 만든다.
  const workId = publicWorkId(character);
  const byPosition = typeof scene === "string" && /^(0|[1-9]\d{0,4})$/.test(scene) ? Number(scene) : -1;
  // 기존 링크는 순번으로, 새 링크는 공개 장면 키로 찾는다. 삭제된 장면을 같은 위치의 다른 장면으로 바꾸지 않는다.
  const index = key === undefined ? byPosition : byPosition < 0 ? -1 :
    scenarios.findIndex(s => shareKey(character.id, s.id) === key);
  const resume = workId && next === `/character/${workId}` ? scenarios[index] : undefined;
  const source = start?.inviteWork ?? (resume && key ? invite : undefined);
  const inviteWork = workId && source ? (await publicInviter(source, null))?.id : undefined;
  const resumedChatPath = resume?.id && resume.id.length <= 200
    ? await chatReturnPath({ characterId, scenarioId: resume.id, scenarioIndex: index, inviteWork })
    : undefined;
  const picked = guest ? scenarios.find(s => s.id === sceneStart(guest.scene)) : start
    ? start.scenarioId ? scenarios.find((s) => s.id === start.scenarioId) : scenarios[start.scenarioIndex]
    : resumedChatPath ? resume : scenarios[0];
  // 가입 도중 삭제된 설정을 첫 번째 설정으로 바꿔 안내하거나 외부 브라우저에 넘기지 않는다.
  const chat = Boolean(picked && (guest || start || resumedChatPath));
  const { visibleImages, coverUrl } = publicGallery(character);
  const portrait = visibleImages.find(i => i.id === character.images[0]?.id);
  return {
    id: character.id,
    name: character.name,
    imageUrl: coverUrl,
    face: { src: portrait?.url ?? coverUrl, frame: portrait?.face },
    quote: guest ? null : openingLine({
      name: character.name,
      description: chat && picked !== scenarios[0] ? "" : publicAssetText(publicIntroText(character), character.images),
      firstMessage: picked?.firstMessage,
    }),
    pairing: character.pairing,
    isOfficial: character.isOfficial,
    publicWorkId: workId,
    recommended: workId && chat ? character.recommendedModel : undefined,
    selection: !guest && chat && workId && picked ? { key: shareKey(workId, picked.id), inviteWork } : undefined,
    publicScene: chat && workId && picked ? scenarios.indexOf(picked) : undefined,
    resumedChatPath,
    resumedDetailPath: resumedChatPath && resume ? `/character/${character.id}?scene=${encodeURIComponent(resume.id)}${inviteWork ? "&inviteWork=" + inviteWork : ""}` : undefined,
    creatorName: character.creator.name,
    scenarioTitle: !guest && chat && picked?.title ? publicText(picked.title, character.name) : null,
    intent: guest ? "guest" : chat ? "chat" : "character",
  };
}
