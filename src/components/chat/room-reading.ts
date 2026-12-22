import { storeVisit } from "./store-visit";

/** 일반 이동은 문서의 메모리에만 둔다. 결제창 이동 시에만 checkout-reading에서 임시 암호문으로 보관한다. */
export type RoomReading = {
  draft: string;
  rejected?: string;
  top: number;
  following: boolean;
};

export function createRoomReadingCache(limit = 32, invalidate?: (id?: string) => void) {
  const rooms = new Map<string, RoomReading>();
  return {
    peek(id: string) { return rooms.get(id); },
    take(id: string) {
      const reading = rooms.get(id);
      rooms.delete(id);
      return reading;
    },
    put(id: string, reading: RoomReading) {
      rooms.delete(id);
      if (rooms.size >= limit) {
        const oldest = rooms.keys().next().value;
        if (oldest !== undefined) {
          rooms.delete(oldest);
          invalidate?.(oldest);
        }
      }
      rooms.set(id, reading);
    },
    clear() {
      rooms.clear();
      invalidate?.();
    },
    forget(id: string) {
      invalidate?.(id);
      rooms.delete(id);
    },
  };
}

export const roomReadings = createRoomReadingCache(32, storeVisit.clear);

/** 위로 돌려 읽기 시작하면 짧은 스크롤이어도 답변이 끝날 때까지 위치를 지킨다. */
export function followsReply(top: number, previous: number, target: number, following: boolean) {
  if (target - top <= 2) return true;
  if (top < previous - 1) return false;
  return following;
}
