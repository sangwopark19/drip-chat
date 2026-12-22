import "server-only";
import type { SpeakerRoster } from "@/lib/cast-format";
import type { ReplyLayout } from "@/lib/reply-layout";
import { bodyChars } from "@/lib/chat-format";
import type { BodyImages } from "@/lib/chat-markdown";
import { TRUNCATED_REFUND_CHARS, type ThinkingEffort } from "@/lib/config";
import { outputBaseTokens } from "@/lib/model-output";
import { getBalance, refundPoints, spendPoints, type Executor } from "@/lib/points";
import type { PrepaidReply } from "./charge-recovery";
import type { ReplyReceipt } from "./generation-types";
import { replyExtraCharge, replyTokens, type PricedModel } from "./pricing";

/*
 * 답변이 끝난 뒤 차감 정산. 보내기 전에는 기본 몫(모델·유저노트·세부기억·로어북)만 받고, 저장할 답변의 토큰 수로
 * - 출력·생각 추가 차감을 받는다 (replyExtraCharge: 모델 기본 출력 토큰을 넘은 본문 100토큰마다·생각 보통·깊음에서 200토큰을 넘은 추론 100토큰마다).
 *   토큰 수는 모델 사용량을 쓰고, 사용량이 없으면(사용자가 멈춤 등) 본문 글자 수로 추정한다.
 * - 출력 상한·제한 시간에 잘린 답변은 추가 차감을 받지 않고, 본문이 1,000자 미만이면 기본 몫까지 돌려준다 (답변은 남긴다).
 * 사용자가 멈춘 답변은 잘린 것으로 보지 않고 받은 만큼 센다.
 * 답변 저장과 같은 트랜잭션(tx)에서 부른다. 저장이 실패하면 함께 되돌아가고, 기본 몫은 생성 실패 환불이 돌려준다.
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
    /** 답변한 모델. cost는 정가 (무제한 이용권으로 기본이 면제돼도 추가 차감은 정가 기준) */
    model: PricedModel;
    /** 이번 답변에 쓴 출력량 배수·생각 단계 (보내기 전에 잔액에 맞춰 낮춘 값) */
    multiplier: number;
    thinking: ThinkingEffort;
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
    /** 보너스 드립만 쓸 수 있는 캐릭터 (2차 창작) */
    bonusOnly: boolean;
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
  const { prepaid, model } = input;
  const tokens = replyTokens(model.id, chars, input.usage);
  const extra = replyExtraCharge({ model, multiplier: input.multiplier, thinking: input.thinking, ...tokens, truncated: input.truncated });
  const receipt: ReplyReceipt = {
    chars,
    outputTokens: extra.outputTokens,
    baseTokens: outputBaseTokens(model.id),
    reasoningTokens: extra.reasoningTokens,
    estimated: tokens.estimated,
    base: prepaid.total,
    output: 0,
    thinking: 0,
    truncated: input.truncated,
    refunded: 0,
    balance: 0,
  };

  if (prepaid.freeReply) receipt.freeReply = "used";
  if (input.truncated && chars < TRUNCATED_REFUND_CHARS && (prepaid.total > 0 || prepaid.freeReply)) {
    if (prepaid.freeReply) receipt.freeReply = "returned";
    receipt.refunded = prepaid.total;
    receipt.balance = await refundPoints(input.userId, prepaid.spent, `잘린 답변 환불 · ${input.label}`, { characterId: input.characterId, chatSource: prepaid.source }, tx);
    return { receipt, cost: 0, paid: 0 };
  }

  if (extra.drips === 0) {
    receipt.balance = await getBalance(input.userId, tx);
    return { receipt, cost: prepaid.total, paid: prepaid.spent.paid };
  }
  const detail = [
    extra.output > 0 ? `출력 ${extra.outputTokens.toLocaleString("ko-KR")}토큰` : "",
    extra.thinking > 0 ? `생각 ${extra.reasoningTokens.toLocaleString("ko-KR")}토큰` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  // 답변은 이미 줬으므로 잔액이 그사이 줄었으면 남은 만큼만 받는다 (보내기 전에 '최대'만큼 잔액을 확인했다). 모자라면 출력 몫부터 채운다.
  const spent = await spendPoints(
    input.userId,
    extra.drips,
    "length",
    `${input.label} · ${detail}`,
    { bonusOnly: input.bonusOnly, characterId: input.characterId, upTo: true, chatSource: prepaid.source },
    tx,
  );
  const got = spent.paid + spent.bonus;
  receipt.output = Math.min(got, extra.output);
  receipt.thinking = got - receipt.output;
  receipt.balance = spent.balance;
  return { receipt, cost: prepaid.total + got, paid: prepaid.spent.paid + spent.paid };
}
