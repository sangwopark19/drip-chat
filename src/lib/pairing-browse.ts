/** 같은 작품을 다시 열거나 이미 본 구간을 왕복해도 탐색량이 늘지 않는다. */
export function createPairingBrowse() {
  let firstWork: string | undefined;
  let screens = 0;
  const furthest = new WeakMap<object, number>();
  let ready = false;

  return {
    get ready() {
      return ready;
    },
    viewWork(id: string) {
      if (ready) return;
      firstWork ??= id;
      if (firstWork !== id) {
        firstWork = undefined;
        ready = true;
      }
    },
    scroll(area: object, position: number, viewport: number) {
      if (ready || viewport <= 0) return;
      const previous = furthest.get(area) ?? 0;
      if (position <= previous) return;
      furthest.set(area, position);
      screens += (position - previous) / viewport;
      if (screens >= 2) {
        firstWork = undefined;
        ready = true;
      }
    },
  };
}
