import { tokensPerChar } from "@/lib/ai/reply-budget";
import { statusWindowChars, statusWindowReserveChars, type StatusWindowConfig } from "@/lib/status-window";

/*
 * 고정 상태창 태그(<hud …/>, lib/status-window.ts)의 출력 토큰 몫. 값은 답변 하나에 300자까지이고 이용자에게 따로 받지 않는다(원가는 서비스가 낸다).
 * - 출력 상한: 태그는 답변 맨 끝에 오므로 본문이 상한을 다 쓰면 가장 먼저 잘린다. 태그 몫만큼 상한을 더 열어 둔다(replyMaxTokens의 reserve).
 * - 답변 뒤 차감: 상태창을 켠 작품이면 모델이 알려 준 출력 토큰에서 다 쓴 태그 몫을 빼고 정산한다. 빼는 몫은 출력 상한에 더 열어 둔
 *   토큰(statusWindowReserveTokens)까지만이다. 본문 글자 수(bodyChars)에는 다 쓴 태그가 들어가지 않고, 형식이 깨진 태그 줄은 본문으로 센다.
 *   상태창이 없는 작품은 같은 모양의 글이 있어도 빼지 않는다.
 * 태그의 토큰 수는 모델 계열의 한국어 글자당 토큰으로 어림한다. 기호·영문은 그보다 적게 들어 조금 넉넉하게(받는 쪽에서는 덜 받게) 잡힌다.
 */

/** 출력 상한에 더 열어 둘 토큰 (상태창이 꺼져 있으면 0) */
export function statusWindowReserveTokens(modelId: string, config: StatusWindowConfig | null | undefined) {
  return Math.ceil(statusWindowReserveChars(config) * tokensPerChar(modelId));
}

/**
 * 모델 사용량에서 상태창 태그 몫을 뺀다 (답변 뒤 차감 정산용). 상태창이 꺼져 있거나 태그가 없으면 받은 값을 그대로 돌려준다.
 * 빼는 몫은 statusWindowReserveTokens까지만이다. 추론 토큰은 건드리지 않고, 보이는 출력(출력 − 추론)이 0 아래로 내려가지 않게 한다.
 * config: 이 작품의 상태창 설정 (character.chatSettings.statusWindow)
 */
export function usageWithoutStatusWindow<T extends { outputTokens: number; reasoningTokens: number }>(
  usage: T | undefined,
  text: string,
  modelId: string,
  config: StatusWindowConfig | null | undefined,
): T | undefined {
  if (!usage) return usage;
  const reserve = statusWindowReserveTokens(modelId, config);
  if (!reserve) return usage;
  const chars = statusWindowChars(text);
  if (!chars) return usage;
  const visible = Math.max(0, usage.outputTokens - usage.reasoningTokens);
  const cut = Math.min(visible, reserve, Math.ceil(chars * tokensPerChar(modelId)));
  return cut > 0 ? { ...usage, outputTokens: usage.outputTokens - cut } : usage;
}
