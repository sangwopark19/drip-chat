import { useCallback, useEffect, useRef, useState } from "react";

export type Call = (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown>;
// 방금 본 화면으로 돌아올 때 뼈대부터 다시 보이지 않게 마지막 값을 들고 있는다. 계정이 바뀌면 비운다.
const kept = new Map<string, unknown>();
/** 채팅·마이에서 보던 자리. 하위 화면이나 다른 탭에 다녀와도 웹처럼 그 자리에서 이어진다. */
export const spots = new Map<string, number>();
let owner = 0;
export function forget() {
  owner++;
  kept.clear();
  spots.clear();
}
/** 화면을 열 때 한 번 읽는다. 다시 읽는 동안에는 이전 값을 그대로 두어 화면이 깜빡이지 않는다. */
export function useLoad<T>(read: () => Promise<T>, name?: string) {
  const [data, set] = useState(() => (name ? (kept.get(name) as T | undefined) : undefined));
  const [failed, fail] = useState(false);
  const latest = useRef(read), request = useRef(0);
  useEffect(() => { latest.current = read; });
  const reload = useCallback(async () => {
    const id = ++request.current, reader = owner;
    try {
      const next = await latest.current();
      if (id !== request.current || reader !== owner) return;
      if (name) kept.set(name, next);
      set(next);
      fail(false);
    } catch {
      if (id === request.current) fail(true);
    }
  }, [name]);
  useEffect(() => {
    const requests = request;
    const timer = setTimeout(() => void reload(), 0);
    return () => { clearTimeout(timer); requests.current++; };
  }, [reload]);
  return { data, failed, reload };
}
