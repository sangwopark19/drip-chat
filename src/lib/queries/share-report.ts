import "server-only";
import { inReview } from "@/db";

/**
 * 권한 검사를 마친 뒤, 관리자 모두에게 동일한 통계만 합친다.
 * 같은 인스턴스의 실행 중인 조회만 공유하고 성공·실패 즉시 지운다.
 * 일자와 필터는 모두 인자로 전달한다. 회원 정보, 권한, 수정 가능한 값은 공유하지 않는다.
 */
export function shareReport<A extends (string | boolean | number | null)[], T>(load: (...args: A) => Promise<T>) {
  const pending = new Map<string, Promise<T>>();
  return (...args: A) => {
    if (inReview()) return load(...args);
    const key = JSON.stringify(args);
    const current = pending.get(key);
    if (current) return current;
    const next = load(...args).finally(() => pending.delete(key));
    pending.set(key, next);
    return next;
  };
}
