/**
 * 서버 인스턴스 안에서 값을 잠깐 기억한다. 같은 시점의 요청들은 조회 한 번(같은 Promise)을 함께 기다린다.
 * 조회가 실패하면 fallback을 돌려주고, 실패한 시각부터 failTtlMs 동안 다시 조회하지 않는다.
 * DB 연결이 모자랄 때(느리게 실패하는 경우 포함) 요청마다 다시 시도해 부하를 키우지 않게 하려는 것이다.
 */
export function createMemo<T>(
  load: () => Promise<T>,
  options: { ttlMs: number; failTtlMs: number; fallback: T; label: string; clock?: () => number },
) {
  const clock = options.clock ?? Date.now;
  let entry: { expires: number; value: Promise<T> } | null = null;
  return {
    get(): Promise<T> {
      const now = clock();
      if (entry && now < entry.expires) return entry.value;
      const next: { expires: number; value: Promise<T> } = {
        expires: now + options.ttlMs,
        value: load().catch((err: unknown) => {
          console.error(`[${options.label}] 조회 실패`, err);
          // 조회를 시작한 시각이 아니라 실패한 시각부터 센다. 느린 실패 뒤 곧바로 다시 묻지 않게 한다.
          next.expires = clock() + options.failTtlMs;
          return options.fallback;
        }),
      };
      entry = next;
      return next.value;
    },
    /** 관리자가 고친 뒤 같은 인스턴스에서는 바로 다시 읽게 한다. 다른 인스턴스는 ttl 안에 따라온다. */
    clear() {
      entry = null;
    },
  };
}
