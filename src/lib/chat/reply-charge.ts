import "server-only";
import { bodyChars } from "@/lib/chat-format";
import type { BodyImages } from "@/lib/chat-markdown";
import { TRUNCATED_REFUND_CHARS } from "@/lib/config";
import { getBalance, refundPoints, spendPoints, type Executor, type SpendResult } from "@/lib/points";
import type { ReplyReceipt } from "./generation-types";
import { lengthCharge } from "./pricing";

/*
 * 답변이 끝난 뒤 차감 정산. 보내기 전에는 기본 몫(모델·유저노트·세부기억·로어북)만 받고, 저장할 답변의 본문 글자 수로
 * - 답변 길이 추가 차감을 받는다 (lengthCharge: '길게'·'아주 길게'에서 1,500자를 넘은 100자마다, 단계 상한까지).
 * - 출력 상한·제한 시간에 잘린 답변은 추가 차감을 받지 않고, 본문이 1,000자 미만이면 기본 몫까지 돌려준다 (답변은 남긴다).
 * 사용자가 멈춘 답변은 잘린 것으로 보지 않고 받은 글자까지 센다.
 * 답변 저장과 같은 트랜잭션(tx)에서 부른다. 저장이 실패하면 함께 되돌아가고, 기본 몫은 생성 실패 환불이 돌려준다.
 */

export type ReplySettlement = {
  receipt: ReplyReceipt;
  /** 이 답변으로 받은 드립 (메시지 cost) */
  cost: number;
  /** cost 중 유료 드립 몫 (메시지 paidCost, 크리에이터 정산 기준) */
  paid: number;
};

export async function settleReplyCharge(
  tx: Executor,
  input: {
    userId: string;
    characterId: string;
    /** 모델 정가 (무제한 이용권으로 기본이 면제돼도 추가 차감은 정가 기준) */
    modelCost: number;
    outputLevel: number;
    text: string;
    /** 화면이 쓰는 본문 이미지 설정 (글자 수를 화면과 같게 센다) */
    images?: BodyImages;
    truncated: boolean;
    /** 보내기 전에 받은 몫 */
    prepaid: { total: number; spent: SpendResult };
    /** 보너스 드립만 쓸 수 있는 캐릭터 (2차 창작) */
    bonusOnly: boolean;
    /** 거래 내역 설명 (캐릭터 · 모델) */
    label: string;
  },
): Promise<ReplySettlement> {
  const chars = bodyChars(input.text, input.images);
  const { prepaid } = input;
  const receipt: ReplyReceipt = { chars, base: prepaid.total, length: 0, truncated: input.truncated, refunded: 0, balance: 0 };

  if (input.truncated && chars < TRUNCATED_REFUND_CHARS && prepaid.total > 0) {
    receipt.refunded = prepaid.total;
    receipt.balance = await refundPoints(input.userId, prepaid.spent, `잘린 답변 환불 · ${input.label}`, { characterId: input.characterId }, tx);
    return { receipt, cost: 0, paid: 0 };
  }

  const due = lengthCharge({ modelCost: input.modelCost, outputLevel: input.outputLevel, chars, truncated: input.truncated }).drips;
  if (due === 0) {
    receipt.balance = await getBalance(input.userId, tx);
    return { receipt, cost: prepaid.total, paid: prepaid.spent.paid };
  }
  // 답변은 이미 줬으므로 잔액이 그사이 줄었으면 남은 만큼만 받는다 (보내기 전에 '최대'만큼 잔액을 확인했다).
  const extra = await spendPoints(
    input.userId,
    due,
    "length",
    `${input.label} · 본문 ${chars.toLocaleString("ko-KR")}자`,
    { bonusOnly: input.bonusOnly, characterId: input.characterId, upTo: true },
    tx,
  );
  receipt.length = extra.paid + extra.bonus;
  receipt.balance = extra.balance;
  return { receipt, cost: prepaid.total + receipt.length, paid: prepaid.spent.paid + extra.paid };
}
