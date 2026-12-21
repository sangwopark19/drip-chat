/** 일반 이동은 문서의 메모리에만 둔다. 결제창 이동 시에만 checkout-reading에서 임시 암호문으로 보관한다. */
export type RoomReading = {
  draft: string;
  top: number;
  following: boolean;
};

export function createRoomReadingCache(limit = 32) {
  const rooms = new Map<string, RoomReading>();
  return {
    take(id: string) {
      const reading = rooms.get(id);
      rooms.delete(id);
      return reading;
    },
    put(id: string, reading: RoomReading) {
      rooms.delete(id);
      if (rooms.size >= limit) {
        const oldest = rooms.keys().next().value;
        if (oldest !== undefined) rooms.delete(oldest);
      }
      rooms.set(id, reading);
    },
    clear() {
      rooms.clear();
    },
    forget(id: string) {
      rooms.delete(id);
    },
  };
}

export const roomReadings = createRoomReadingCache();

/** 위로 돌려 읽기 시작하면 짧은 스크롤이어도 답변이 끝날 때까지 위치를 지킨다. */
export function followsReply(top: number, previous: number, target: number, following: boolean) {
  if (target - top <= 2) return true;
  if (top < previous - 1) return false;
  return following;
}
