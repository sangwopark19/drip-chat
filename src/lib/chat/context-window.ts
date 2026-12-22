import { MEMORY_BOOK_INTERVAL } from "@/lib/config";

/*
 * 모델에 보낼 대화 구간(문맥 창) 계산 (순수 함수).
 * Venice는 Claude 요청의 시스템 프롬프트와 끝에서 두 번째 사용자 메시지까지를 자동으로 캐시한다.
 * 캐시는 앞부분이 글자 그대로 같아야 읽히므로, 창을 메시지 하나씩 밀면 창이 찬 뒤로는 매 턴 대화 기록 전체를
 * 캐시에 새로 쓴다(쓰기는 입력가의 125%, 읽기는 5%). 그래서 시작점을 블록 단위로 정한다.
 * 기억 범위를 넘으면 블록만큼 한 번에 밀어내고, 다음 블록이 찰 때까지 앞부분을 그대로 둔다.
 * https://docs.venice.ai/guides/features/prompt-caching
 */

/**
 * 창을 한 번에 밀어내는 메시지 수. 메모리북 갱신 주기와 같게 둔다.
 * 메모리북은 시스템 프롬프트에 있어 바뀌면 캐시를 새로 쓰므로, 창이 넘어가는 턴에 함께 바뀌는 편이 싸다.
 * 창이 처음 넘어가기 전의 메모리북은 시스템 프롬프트가 아니라 턴 문맥에 둔다(lib/ai/prompt.ts memoryBookPlacement).
 */
export const CONTEXT_BLOCK_MESSAGES = MEMORY_BOOK_INTERVAL;

/** 모델에 보내는 최근 대화의 총 글자 수 상한 (약 2만~3만 토큰) */
export const CONTEXT_CHAR_BUDGET = 60_000;

/** 기억 범위에 맞춘 블록 크기. 기억 범위가 짧으면 창이 너무 줄지 않게 절반까지만 밀어낸다. */
export function contextBlockSize(limit: number) {
  return Math.max(1, Math.min(CONTEXT_BLOCK_MESSAGES, Math.floor(limit / 2)));
}

/**
 * 기록에서 모델에 보낼 구간을 고른다.
 * - recent: 기록 끝부분 메시지 (오래된 순, 최소 min(total, limit)개)
 * - total: 기록 전체 메시지 수
 * start는 기록 전체에서 0부터 센 창의 시작 순번이다. 블록 크기의 배수라 같은 기록이면 항상 같은 값이고,
 * 메시지가 늘어도 블록 경계를 넘을 때만 바뀐다. 창 길이는 limit − 블록 크기 + 1 ~ limit개다.
 */
export function contextWindow<T extends { content: string }>(
  recent: T[],
  total: number,
  limit: number,
  budget: number = CONTEXT_CHAR_BUDGET,
) {
  const step = contextBlockSize(limit);
  const offset = total - recent.length;
  let start = Math.max(total > limit ? Math.ceil((total - limit) / step) * step : 0, offset);
  const charsFrom = (s: number) => recent.slice(s - offset).reduce((sum, m) => sum + m.content.length, 0);
  // 메시지당 요금이 고정이라 글자 수에도 상한을 둔다. 넘치면 블록 단위로 더 밀어낸다.
  while (start + step < total && charsFrom(start) > budget) start += step;
  // 마지막 블록만으로도 넘치면 메시지 단위로 줄인다 (최근 메시지 하나는 남긴다).
  while (start < total - 1 && charsFrom(start) > budget) start++;
  return { start, messages: recent.slice(start - offset) };
}
