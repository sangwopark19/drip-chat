import "server-only";
import { WITHDRAWN_CREATOR_ID } from "@/lib/config";
import { isSuspended } from "@/lib/moderation";
import { characterAccess, type CharacterWithMeta } from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

/*
 * 대화 가능 여부. 대화할 수 없으면 채팅 화면은 지난 대화를 읽기 전용으로 보여 주고,
 * 채팅·음성·이미지 API는 같은 이유로 요청을 거절한다. 근거는 characterAccess(탐색 영역과 공용).
 */

/** adult: 성인 인증·성인작 보기가 필요함, closed: 사이트가 성인 콘텐츠를 숨기는 중(성인 언급 없이 안내). 둘 다 지난 대화 내용도 가린다 */
export type ChatBlockCode = "suspended" | "deleted" | "violated" | "private" | "reviewing" | "adult" | "closed";
export type ChatBlock = { code: ChatBlockCode; message: string };

/** 지난 대화 내용까지 가려야 하는 차단인지 */
export function hidesChatContent(block: ChatBlock | null) {
  return block?.code === "adult" || block?.code === "closed";
}

export function chatBlock(character: CharacterWithMeta, current: CurrentUser): ChatBlock | null {
  if (isSuspended(current)) {
    return { code: "suspended", message: "이용이 정지된 계정이라 지금은 대화할 수 없어요. 자세한 내용은 고객센터에 문의해 주세요." };
  }
  switch (characterAccess(character, current)) {
    case "ok":
      return null;
    case "deleted":
      return {
        code: "deleted",
        message:
          character.creatorId === WITHDRAWN_CREATOR_ID
            ? "제작자가 탈퇴해 삭제된 캐릭터예요. 지난 대화는 볼 수 있지만 더 이어갈 수는 없어요."
            : "제작자가 삭제한 캐릭터예요. 지난 대화는 볼 수 있지만 더 이어갈 수는 없어요.",
      };
    case "violated":
      return { code: "violated", message: "운영 정책 위반으로 대화가 중단된 캐릭터예요. 지난 대화만 볼 수 있어요." };
    case "reviewing":
      return { code: "reviewing", message: "심사 중인 캐릭터라 잠시 대화할 수 없어요. 심사가 끝나면 다시 이어갈 수 있어요." };
    case "adult_login":
    case "adult_verify":
      return { code: "adult", message: "성인 인증을 마친 계정만 이 대화를 열 수 있어요." };
    case "adult_toggle":
      return { code: "adult", message: "성인 콘텐츠 보기가 꺼져 있어 이 대화를 열 수 없어요. 설정의 세이프티 메뉴에서 켤 수 있어요." };
    case "adult_closed":
      return { code: "closed", message: "운영 정책에 따라 지금은 열 수 없는 대화예요." };
    default:
      if (character.status === "withdrawn") {
        return { code: "private", message: "제작자가 탈퇴를 신청해 지금은 대화할 수 없는 캐릭터예요. 지난 대화는 볼 수 있어요." };
      }
      return { code: "private", message: "비공개로 바뀐 캐릭터예요. 지난 대화는 볼 수 있지만 더 이어갈 수는 없어요." };
  }
}
