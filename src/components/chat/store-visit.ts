import type { RoomOutput } from "@/lib/chat/room-wallet";
import { READING_TTL } from "./checkout-reading";

/** 문서 메모리에 한 번에 한 방만 둔다. 주소나 쿠키에는 방·계정·모델과 복원 키를 넣지 않는다. */
type Source = { userId: string; roomId: string; modelId: string; readingKey: string; /** 이 기기에서 고른 답변 길이·생각 */ output?: RoomOutput };
export type StoreVisit = Source & { expires: number };

export function createStoreVisit() {
  let visit: StoreVisit | null = null;
  const listeners = new Set<() => void>();
  function replace(value: StoreVisit | null) {
    visit = value;
    listeners.forEach(fn => fn());
  }
  return {
    begin(source: Source, now = Date.now()) {
      replace({ ...source, expires: now + READING_TTL });
    },
    snapshot: () => visit,
    available(value: StoreVisit, userId: string, now = Date.now()) {
      return value === visit && value.userId === userId && now < value.expires;
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    end(value: StoreVisit) {
      if (value === visit) replace(null);
    },
    clear(roomId?: string) {
      if (visit && (!roomId || visit.roomId === roomId)) replace(null);
    },
  };
}

export const storeVisit = createStoreVisit();
