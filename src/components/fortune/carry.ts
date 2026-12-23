import type { ChatThread } from "./fortune-chat";
import type { FortuneKind, FortuneView, SajuInput } from "@/lib/fortune/shared";

/*
 * 비회원이 결과를 본 뒤 가입하거나 로그인하고 돌아와도 이어서 보게, 결과를 이 탭(sessionStorage)에만 잠시 둔다.
 * 서버에는 보내지 않는다. 30분이 지났거나 로그인하고 한 번 꺼내 썼으면 지운다.
 */
export type Carried = { kind: FortuneKind; intent: "save" | "chat"; view: FortuneView; thread: ChatThread; input?: SajuInput };
const KEY = "areun-fortune-carry";
const KEEP_MS = 30 * 60_000;

export function carry(value: Carried) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...value, at: Date.now() }));
  } catch {
    // 저장이 막힌 브라우저에서는 로그인한 뒤 운세를 다시 본다.
  }
}

export function dropCarried() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 저장이 막힌 브라우저에는 남은 것도 없다.
  }
}

export function carried(kind: FortuneKind): Carried | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as (Carried & { at: number }) | null;
    if (!value) return null;
    if (Date.now() - value.at > KEEP_MS) {
      dropCarried();
      return null;
    }
    return value.kind === kind ? value : null;
  } catch {
    return null;
  }
}
