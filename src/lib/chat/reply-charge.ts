import "server-only";
import type { SpeakerRoster } from "@/lib/cast-format";
import type { ReplyLayout } from "@/lib/reply-layout";
import { bodyChars } from "@/lib/chat-format";
import type { BodyImages } from "@/lib/chat-markdown";
import { TRUNCATED_REFUND_CHARS } from "@/lib/config";
import { outputBaseTokens } from "@/lib/model-output";
import { getBalance, partialSpend, refundPoints, type Executor } from "@/lib/points";
import type { PrepaidReply } from "./charge-recovery";
import type { ReplyReceipt } from "./generation-types";
import { replyTokens } from "./pricing";

/*
 * 답변이 끝난 뒤 차감 확정. 값은 보내기 전에 모두 받았고(messageCost), 답변이 얼마나 길든 여기서 더 받지 않는다.
 * 출력 상한·제한 시간에 잘린 답변만 돌려준다.
 * - 본문이 1,000자 미만이면 받은 금액 전부와 출석 무료 답변 횟수 (답변은 남긴다)
 * - 그보다 길면 길이·생각 고정가
 * 사용자가 멈춘 답변은 잘린 것으로 보지 않는다.
 * 답변 저장과 같은 트랜잭션(tx)에서 부른다. 저장이 실패하면 함께 되돌아가고, 받은 금액은 생성 실패 환불이 돌려준다.
 */

export type ReplySettlement = {
  receipt: ReplyReceipt;
  /** 이 답변으로 받은 드립 (메시지 cost) */
  cost: number;
  /** cost 중 유료 드립 몫 (메시지 paidCost, 제작자 정산 기준) */
  paid: number;
};

export async function settleReplyCharge(
  tx: Executor,
  input: {
    userId: string;
    characterId: string;
    modelId: string;
    /** 받은 금액 중 길이·생각 고정가 (messageCost). 답변이 잘리면 돌려준다 */
    fixed: { length: number; thinking: number };
    /** 모델 사용량 (없으면 본문 글자 수로 추정) */
    usage?: { outputTokens: number; reasoningTokens: number };
    text: string;
    /** 화면이 쓰는 본문 이미지 설정 (글자 수를 화면과 같게 센다) */
    images?: BodyImages;
    layout?: ReplyLayout;
    /** 대사 앞 화자 표시(@이름@)를 글자 수에서 뺀다 */
    speakerMarkers?: boolean;
    /** 고정 상태창을 켠 작품이면 다 쓴 상태창 태그를 본문 글자 수에서 뺀다 */
    statusWindow?: boolean;
    /** 그 작품의 화자 명단 (인물 카드·캐릭터 본인) */
    speakerRoster?: SpeakerRoster | null;
    truncated: boolean;
    /** 보내기 전에 받은 몫 */
    prepaid: PrepaidReply;
    /** 거래 내역 설명 (캐릭터 · 모델) */
    label: string;
  },
): Promise<ReplySettlement> {
  const chars = bodyChars(input.text, input.images, {
    statusWindow: input.statusWindow,
    layout: input.layout,
    speakerMarkers: input.speakerMarkers,
    speakerRoster: input.speakerRoster,
  });
  const { prepaid, fixed, truncated, modelId } = input;
  const extra = fixed.length + fixed.thinking;
  const whole = truncated && chars < TRUNCATED_REFUND_CHARS;
  const returned = whole ? prepaid.total : truncated ? extra : 0;
  const kept = truncated && !whole ? { length: 0, thinking: 0 } : fixed;
  const receipt: ReplyReceipt = {
    chars,
    ...replyTokens(modelId, chars, input.usage),
    baseTokens: outputBaseTokens(modelId),
    base: prepaid.total - extra,
    output: kept.length,
    thinking: kept.thinking,
    truncated,
    refunded: whole ? returned : 0,
    returned,
    balance: 0,
  };
  if (prepaid.freeReply) receipt.freeReply = whole ? "returned" : "used";
  if (returned === 0) {
    receipt.balance = await getBalance(input.userId, tx);
    return { receipt, cost: prepaid.total, paid: prepaid.spent.paid };
  }
  const back = partialSpend(prepaid.spent, returned);
  receipt.balance = await refundPoints(
    input.userId,
    back,
    `잘린 답변 환불 · ${input.label}`,
    { characterId: input.characterId, chatSource: prepaid.source },
    tx,
  );
  return { receipt, cost: prepaid.total - returned, paid: prepaid.spent.paid - back.paid };
}
