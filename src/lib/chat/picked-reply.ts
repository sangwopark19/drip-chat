/*
 * 작품 상세에서 고른 추천 답장을 대화방에 한 번만 넘긴다.
 *
 * 회원의 답장은 크라운을 쓴다. 그래서 '골랐다'는 사실을 주소에 싣지 않는다(누가 만든 링크를 여는 것만으로 전송되면 안 된다).
 * 이 화면에서 직접 누른 순간에만 이 탭의 세션 저장소에 적고, 대화방은 읽는 즉시 지운 뒤 작품·시작 설정·시각이 모두 맞을 때만 보낸다.
 * 답장 글은 적지 않는다. 대화방이 서버에서 받은 추천 답장 목록에서 번호로 찾는다.
 */

const STORAGE_KEY = "areun.picked-reply.v1";
/** 누른 뒤 대화방이 열릴 때까지 기다리는 시간. 지나면 버린다 */
export const PICKED_REPLY_TTL = 60_000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Picked = { work: string; scene: string; index: number; at: number; cost?: number };

/** 저장소를 막은 브라우저에서는 대화방만 열리고 전송되지 않는다 */
function withStore<T>(store: StorageLike | undefined, run: (store: StorageLike) => T): T | null {
  try {
    return run(store ?? window.sessionStorage);
  } catch {
    return null;
  }
}

/**
 * 사용자가 추천 답장을 누른 순간에만 부른다. index는 시작 설정의 추천 답장(replySuggestions) 원래 번호다.
 * cost는 누를 때 화면이 보여 준 1회 값이다. 회원 대화방은 실제 값이 이보다 비싸면 보내지 않는다.
 */
export function putPickedReply({ work, scene, index, cost }: Omit<Picked, "at">, store?: StorageLike, now = Date.now()) {
  withStore(store, s => s.setItem(STORAGE_KEY, JSON.stringify({ work, scene, index, cost, at: now } satisfies Picked)));
}

/** 답장을 고르지 않고 시작할 때, 앞서 고르고 보내지 못한 답장이 뒤늦게 전송되지 않게 지운다 */
export function dropPickedReply(store?: StorageLike) {
  withStore(store, s => s.removeItem(STORAGE_KEY));
}

/** 대화방이 한 번 읽는다. 맞지 않는 값이어도 지우므로 새로 고침이나 뒤로 가기로 다시 나오지 않는다 */
export function takePickedReply(work: string, scene: string, store?: StorageLike, now = Date.now()): { index: number; cost?: number } | null {
  return withStore(store, s => {
    const raw = s.getItem(STORAGE_KEY);
    if (raw === null) return null;
    s.removeItem(STORAGE_KEY);
    const saved = JSON.parse(raw) as Partial<Picked> | null;
    const age = now - Number(saved?.at);
    if (saved?.work !== work || saved.scene !== scene || !(age >= 0 && age <= PICKED_REPLY_TTL)) return null;
    if (!Number.isSafeInteger(saved.index) || saved.index! < 0) return null;
    return { index: saved.index!, ...(typeof saved.cost === "number" && { cost: saved.cost }) };
  });
}
