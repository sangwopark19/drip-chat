/*
 * 브라우저 뒤로·앞으로 가기를 라우터보다 먼저 받아 보는 자리.
 *
 * popstate는 창에 바로 오는 이벤트라 브라우저에 따라 capture와 상관없이 등록한 순서대로 불린다(Chromium).
 * 화면에서 등록하면 라우터가 이미 화면을 바꾼 뒤에 불리므로, 라우터가 뜨기 전(instrumentation-client.ts)에 하나만 등록해 두고
 * 필요한 화면이 guardBack으로 잠깐 빌려 쓴다. 빌린 화면이 없으면 아무 일도 하지 않는다.
 */

type Handler = (event: PopStateEvent) => void;
let current: Handler | null = null;

export function startBackGuard() {
  window.addEventListener("popstate", (event) => current?.(event), true);
}

/** 뒤로·앞으로 가기를 받는다. 돌려준 함수를 부르면 풀린다 */
export function guardBack(handler: Handler) {
  current = handler;
  return () => {
    if (current === handler) current = null;
  };
}
