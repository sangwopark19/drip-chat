import { speakerRoster, stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import { withoutCommand } from "@/lib/chat-commands";
import { parseAssistantText } from "@/lib/chat-format";
import { plainText } from "@/lib/chat-markdown";

/*
 * 채팅 목록의 마지막 메시지 한 줄 미리보기 (서버·클라이언트 공용, 순수 함수).
 * 상태 태그·마크다운 기호·이미지를 걷어낸다. 고정 상태창 태그는 상태창을 켠 작품만 빼고,
 * 인물 카드가 있는 작품은 화자 표시(@이름@)를 말풍선과 같은 명단(speakerRoster: 인물 카드의 이름·별명과 캐릭터 본인)으로 뺀다.
 * 명단을 넘기므로 지문 앞의 표시(`@민재@ 고개를 든다`)와 띄어쓰기가 있는 이름도 빠진다.
 * 이름을 넘기면 이름 자리({{user}}·{{char}})를 대화방 화면처럼 채운다.
 */

export const CHAT_PREVIEW_MAX = 120;

type ChatPreviewOptions = {
  /** 마지막 메시지가 제작자 단축어를 쓴 사용자 메시지면 그 이름 (명령 대신 "(이름)"으로 보여 준다) */
  commandName?: string | null;
  /** 작품의 인물 카드 이름·별명. 비어 있으면 화자 표시를 읽지 않는다(인물 카드 없는 작품은 본문 그대로) */
  cast?: SpeakerRoster | null;
  /** 캐릭터 본인 이름 (화자 명단에 넣는다) */
  characterName?: string | null;
  /** 고정 상태창을 켠 작품인지 */
  statusWindow?: boolean;
  /** 이름 자리를 채울 이름: 그 방의 페르소나 이름과 캐릭터 이름 (대화방 화면과 같은 값). 없으면 자리를 그대로 둔다 */
  names?: { user: string; char: string } | null;
};

/** 미리보기와 같은 규칙으로 읽은 본문 전체 (줄바꿈은 그대로, 자르지 않는다). 홈의 '마지막 대사'(lib/home-quote.ts)도 쓴다 */
export function chatPlainText(text: string | null | undefined, opts: ChatPreviewOptions = {}) {
  if (!text) return "";
  const commands = opts.commandName ? [{ id: "", name: opts.commandName }] : [];
  const body = withoutCommand(parseAssistantText(text, { statusWindow: opts.statusWindow, names: opts.names ?? undefined }).body, commands);
  const stripped = opts.cast?.length ? stripSpeakerMarkers(body, speakerRoster(opts.cast, opts.characterName)) : body;
  return plainText(stripped);
}

export function chatPreview(text: string | null | undefined, opts: ChatPreviewOptions = {}) {
  return chatPlainText(text, opts).replace(/\s+/g, " ").trim().slice(0, CHAT_PREVIEW_MAX);
}
