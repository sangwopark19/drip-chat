import type { ReactNode } from "react";
import type { RoomBalance } from "@/lib/chat/room-wallet";
import type { VoiceChoice } from "@/lib/voices";
import type { UIMessage } from "ai";
import type { CastMember, CharacterChatSettings, CharacterImage, MessageAttachment, StartingScenario } from "@/db/schema";
import type { ResolvedSpeaker } from "@/lib/cast-format";
import type { CommandRef, PublicCommand } from "@/lib/chat-commands";
import type { ChatBlock } from "@/lib/chat/access";
import type { ChatStreamData, GenerationInfo } from "@/lib/chat/generation-types";
import type { StatusWindowDisplay } from "@/lib/status-window";

/** 채팅 응답 스트림의 data 파트 */
export type ChatDataParts = ChatStreamData;

export type ChatUIMessage = UIMessage<never, ChatDataParts>;

/** 화면에서 바로 바꾸는 채팅방 단위 설정 (서버 chat_rooms 컬럼) */
export type RoomState = {
  adminTest?: boolean;
  id: string;
  resumeHint?: string | null;
  title: string;
  userNote: string;
  personaId: string | null;
  userNoteId: string | null;
  scenarioIndex: number;
  storyMode: boolean;
  impersonation: boolean;
  imagesEnabled: boolean;
  /** 멀티 이미지: 끄면 답변 본문 이미지는 첫 장만 보여준다 */
  multiImage: boolean;
  statusTop: boolean;
  voice: VoiceChoice;
  autoImage: boolean;
  /** 성인 장면 모드의 본문 장면 이미지 (답변 중 이미지 자리에 확인 없이 그린다) */
  inlineImages: boolean;
  bubble: string;
  lorebookLimit: number;
  /** 제작자가 로어북 상한을 줄여 방 설정이 자동 조정됐는지 */
  lorebookAdjusted: boolean;
  memoryBookAuto: boolean;
  hasMemoryBook: boolean;
  detailedMemory: boolean;
  memoryChunks: number;
  messageCount: number;
  memoryCount: number;
  branchedFrom: string | null;
};

/** 인물 카드 중 대화 화면이 쓰는 항목 (화자 이름·얼굴 찾기: lib/cast-format.ts resolveCastSpeaker). 카드 본문은 내려보내지 않는다 */
export type ChatCastMember = Pick<CastMember, "id" | "name" | "aliases" | "imageId">;

export type ChatCharacter = {
  id: string;
  name: string;
  /** 공개 에셋 + 이 방에서 해금된 비공개 에셋 */
  images: CharacterImage[];
  /** 인물 카드 명단 (없는 작품은 빈 배열) */
  cast: ChatCastMember[];
  /** 아직 해금하지 않은 비공개 에셋 수 */
  lockedImages: number;
  isAdult: boolean;
  nonCommercial: boolean;
  recommendedModel: string | null;
  /**
   * 제작자 권장 출력량·생각 (lib/model-output.ts의 characterOutputDefaults). 대화의 기본값이고 사용자가 채팅 설정에서 바꿀 수 있다.
   * outputLevel·thinkingLevel은 2026-10-30 전 캐릭터의 이전 값이다.
   */
  chatSettings: Pick<CharacterChatSettings, "modelConfig" | "outputLevel" | "thinkingLevel">;
  /** 시스템 템플릿. 프롬프트 확장(custom_plus)은 감정 이미지·본문 이미지 코드를 대화에 보여 주지 않는다 */
  systemTemplate: string;
  lorebookCount: number;
  lorebookMax: number;
  /** 이 작품 단축어 (지시문 없이). retired는 지난 메시지 칩에만 쓰고 "/" 목록에는 넣지 않는다 (lib/chat-commands.ts) */
  commands: PublicCommand[];
  /** 제작자가 켠 고정 상태창 (항목 이름·시작 값의 {{user}}·{{char}}는 이름으로 바꾼 것). 없거나 꺼져 있으면 null */
  statusWindow: StatusWindowDisplay | null;
};

export type MessageExtras = {
  layouts?: import("@/lib/reply-layout").ReplyLayouts;
  attachments: MessageAttachment[];
  rating?: "like" | "dislike";
  /**
   * 사용자 메시지의 제작자 단축어 기록 (messages.meta.command). 저장된 메시지는 기록(없으면 null)으로만 칩을 만들고,
   * undefined는 이 화면에서 방금 보내 아직 기록을 모르는 메시지다 (lib/chat-commands.ts displayCommands).
   */
  command?: CommandRef | null;
};

export type ImageRating = { rating: number | null; feedback: string };

export type ChatPass = { kind: string; expiresAt: string };

export type ChatModelInfo = {
  id: string;
  name: string;
  description: string;
  tier: string;
  cost: number;
  supportsReasoning: boolean;
  isDefault: boolean;
  badge: string;
  listCost: number | null;
};

export type PersonaOption = { id: string; name: string; description: string; isDefault: boolean };
export type RoomSummary = { id: string; title: string; lastMessageAt: Date | string; messageCount: number; scenarioIndex?: number };

export type UserNoteItem = {
  id: string;
  characterId: string | null;
  title: string;
  content: string;
  extended: boolean;
  updatedAt: string;
};

export type ChatViewProps = {
  room: RoomState;
  character: ChatCharacter;
  /** 첫 화면의 그림과 PC의 왼쪽 표지 (lib/guest/stage.ts stageArt). 내용을 가리는 방에는 없다 */
  stage: { cover: string | null; art: string | null; speaks: boolean } | null;
  /** pickId: 작품 상세에서 고른 답장을 받을 시작 설정. 추천 답장이 상세와 다른 광고 장면의 방에는 없다 */
  scenario: (Pick<StartingScenario, "title" | "date" | "location" | "replySuggestions"> & { pickId?: string }) | null;
  /** speaker: 시작 설정이 정한 첫 대사 화자 (인물 카드). 없으면 캐릭터 본인의 말풍선이다 */
  opening: { situation: string; firstMessage: string; playGuide: string; speaker?: ResolvedSpeaker };
  initialMessages: ChatUIMessage[];
  initialVariants: Record<string, string[]>;
  initialExtras: Record<string, MessageExtras>;
  imageRatings: Record<string, ImageRating>;
  models: ChatModelInfo[];
  initialModelId: string;
  personas: PersonaOption[];
  /** 이 방에서 캐릭터가 부르는 내 이름과 출처 */
  persona: { name: string; source: "persona" | "default" | "alias" };
  rooms: RoomSummary[];
  notes: UserNoteItem[];
  wallet: RoomBalance;
  own: boolean;
  viewerId: string;
  readingKey: string | null;
  paymentNotice: ReactNode;
  /** 장면 이미지 1장 정가 (만들 수 없으면 null) */
  sceneImageCost: number | null;
  /** 성인 장면 모드: 방에서 본문 장면 이미지를 켜면 답변 본문의 이미지 자리(<image scene/>)에 장면 이미지를 자동으로 그린다 */
  explicitScene: boolean;
  /** 페이지를 그릴 때 생성 중이던 답변 (들어오면 이어 받는다) */
  activeGeneration: GenerationInfo | null;
  /** 화면을 열 때 이 회원이 어느 방에서도 메시지를 보낸 적이 없었는지. 광고 전환 추적을 켠 빌드에서만 채우고, 메시지를 받을 때 서버가 다시 확인한다(lib/ads) */
  firstChat?: boolean;
  /** 페이지를 그릴 때의 마지막 방 이벤트 번호 (그 뒤에 다른 화면에서 생긴 변경을 받는다) */
  syncSeq: number;
  /** 답변 본문 ![](주소) 허용 목록 (이 사이트 업로드·저장소 공개 주소 접두어) */
  imagePrefixes: string[];
  block: ChatBlock | null;
};

/** 스트림으로 이어 붙은 메시지에서 마지막 단계의 텍스트만 읽는다 (이어쓰기 요청은 직전 답변 뒤에 붙는다). */
export function textOf(m: { parts: UIMessage["parts"] }) {
  const start = m.parts.findLastIndex((p) => p.type === "step-start");
  return m.parts
    .slice(start + 1)
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("");
}
