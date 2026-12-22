/** 렌더 완료와 실제로 화면에 나타난 시점을 구분한다. 텍스트나 좌표는 수집하지 않는다. */
export function whenVisible(target: Element | null | undefined, show: () => void, minimum = 0) {
  if (!target || typeof IntersectionObserver !== "function") return;
  let active = true;
  let visible = false;
  function check() {
    if (!active || !visible || !target?.isConnected || document.visibilityState !== "visible") return;
    dispose();
    show();
  }
  const observer = new IntersectionObserver(entries => {
    const entry = entries.at(-1);
    visible = !!entry && entry.isIntersecting && entry.intersectionRatio > 0 && entry.intersectionRatio >= minimum;
    check();
  }, { threshold: minimum });
  function dispose() {
    active = false;
    observer.disconnect();
    document.removeEventListener("visibilitychange", check);
  }
  document.addEventListener("visibilitychange", check);
  observer.observe(target);
  return dispose;
}

export const nowMs = () => performance.now();

export function elapsedMs(start: number) {
  return Math.max(0, Math.min(600_000, Math.round(performance.now() - start)));
}
