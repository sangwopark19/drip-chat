import "server-only";
import { readChatStart } from "@/lib/chat/start-intent";
import { publicIntroText } from "@/lib/character-intro";
import { openingLine } from "@/lib/home-quote";
import { publicScenario } from "@/lib/opening-scene";
import { publicAssetText } from "@/lib/intro-design";
import { characterAccess, getCharacter } from "@/lib/queries/characters";
import { publicOfficialId } from "./auth-entry";
import { nextTarget } from "./next-target";

/** 로그인·가입 화면에 '이 캐릭터와 이어서 대화한다'로 보여 줄 정보 */
export type AuthCharacter = {
  id: string;
  name: string;
  imageUrl: string | null;
  quote: string | null;
  pairing: string;
  isOfficial: boolean;
  publicOfficialId?: string;
  creatorName: string;
  /** 대화 시작 표로 왔을 때 고른 시작 설정 이름 */
  scenarioTitle: string | null;
  /** 대화를 시작하려다 왔는지(표) 아니면 상세 화면의 다른 동작(좋아요·댓글 …)으로 왔는지 */
  intent: "chat" | "character";
};

/**
 * next가 가리키는 캐릭터를 비로그인 방문자 기준으로 읽는다. 로그인 전에도 상세 화면에서 볼 수 있는 캐릭터만 돌려주고
 * (비공개·심사 중·성인 캐릭터는 null), 대사는 홈 대사 카드와 같은 규칙(lib/home-quote.ts)으로 고른다.
 */
export async function authCharacter(next: string): Promise<AuthCharacter | null> {
  const target = nextTarget(next);
  if (!target) return null;
  const start = target.kind === "chat-start" ? await readChatStart(target.ticket) : null;
  const characterId = target.kind === "chat-start" ? start?.characterId : target.characterId;
  if (!characterId) return null;
  const character = await getCharacter(characterId);
  if (!character || characterAccess(character, null) !== "ok") return null;

  const scenarios = character.scenarios.map(s => publicScenario(s, character.images));
  const picked = start
    ? (start.scenarioId ? scenarios.find((s) => s.id === start.scenarioId) : scenarios[start.scenarioIndex]) ?? scenarios[0]
    : scenarios[0];
  return {
    id: character.id,
    name: character.name,
    imageUrl: character.images.find((image) => !image.hidden)?.url ?? null,
    quote: openingLine({ name: character.name, description: publicAssetText(publicIntroText(character), character.images), firstMessage: picked?.firstMessage }),
    pairing: character.pairing,
    isOfficial: character.isOfficial,
    publicOfficialId: publicOfficialId(character),
    creatorName: character.creator.name,
    scenarioTitle: start && picked?.title ? picked.title : null,
    intent: start ? "chat" : "character",
  };
}
