import { getDeadline, waitUntil } from "@vercel/functions";

/**
 * 쉬는 DB 연결이 실제로 닫힐 때까지 Vercel 요청을 잠깐 살려 둔다.
 *
 * Vercel Fluid compute는 요청이 끝나면 인스턴스를 멈추고, 멈춘 동안에는 postgres.js의 idle_timeout 타이머가 돌지 않는다.
 * 그래서 쉬는 연결이 인스턴스가 사라질 때까지 풀러(Supavisor, 클라이언트 연결 200개 한도)에 남는다. 새 배포로 승격하면 옛 인스턴스가 쥔
 * 연결과 새 인스턴스가 여는 연결이 겹쳐 EMAXCONN이 났다(2026-12-02 승격 두 번 모두, /tags 크롤러와 겹침).
 * Vercel의 @vercel/functions attachDatabasePool과 같은 방식이다. 다만 그 함수는 pg·mysql 등만 받고 postgres.js에는
 * "Unsupported database pool type"을 던져서 직접 구현한다.
 * - 연결을 돌려줄 때마다 idle_timeout + 100ms만큼 waitUntil로 요청을 붙잡는다. 그동안 타이머가 돌아 쉬는 연결이 닫힌다.
 * - 새로 돌려주면 이전 대기를 풀고 다시 건다(가장 최근 요청 하나가 인스턴스를 붙잡는다).
 * - 함수 마감 1초 전을 넘기지 않는다.
 * Vercel 밖(로컬·스크립트·테스트)에서는 아무것도 하지 않는다. 그곳에서는 idle_timeout 타이머가 그대로 돈다.
 */
export type IdleKeeperDeps = {
  enabled: boolean;
  waitUntil: (promise: Promise<unknown>) => unknown;
  getDeadline: () => Date | undefined;
  now: () => number;
};

const vercelDeps = (): IdleKeeperDeps => ({
  // 빌드 단계에는 VERCEL_URL·VERCEL_REGION이 없어 기다릴 필요가 없다(attachDatabasePool과 같은 조건).
  enabled: Boolean(process.env.VERCEL_URL && process.env.VERCEL_REGION),
  waitUntil,
  getDeadline,
  now: Date.now,
});

export function createIdleKeeper(idleMs: number, deps: IdleKeeperDeps = vercelDeps()) {
  let previous: { timer: ReturnType<typeof setTimeout>; resolve: () => void } | null = null;
  return function keepUntilIdleClosed() {
    if (!deps.enabled || idleMs <= 0) return;
    if (previous) {
      clearTimeout(previous.timer);
      previous.resolve();
    }
    const now = deps.now();
    const deadline = deps.getDeadline()?.getTime() ?? now + 15 * 60_000;
    const wait = Math.min(idleMs + 100, Math.max(100, deadline - now - 1_000));
    let entry: { timer: ReturnType<typeof setTimeout>; resolve: () => void } | null = null;
    const promise = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (previous === entry) previous = null;
        resolve();
      }, wait);
      entry = { timer, resolve };
    });
    previous = entry;
    try {
      deps.waitUntil(promise);
    } catch {
      // 요청 밖에서 불리면 붙잡을 요청이 없다. 타이머는 그대로 끝난다.
    }
  };
}
