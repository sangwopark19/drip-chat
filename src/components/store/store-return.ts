/** AI 이미지·후원에서 충전하러 갈 때 이 탭에만 돌아갈 주소를 남긴다. 결제 완료 화면이 홈 대신 그 화면으로 보낸다. */
const STORE_KEY = "areun.store.return.v1";
const TTL = 45 * 60_000;
/** 결제 뒤 버튼이 바깥이나 엉뚱한 화면으로 가지 않게 저장할 때와 읽을 때 모두 확인한다. */
const ALLOWED = /^\/(ai-image|creator\/[\w-]+|character\/[\w-]+)(\?[^#\\]*)?$/;

export type StoreReturn = { href: string; label: string };

export function saveStoreReturn(href: string, store: Pick<Storage, "setItem">, now = Date.now()) {
  if (ALLOWED.test(href)) store.setItem(STORE_KEY, JSON.stringify({ href, expires: now + TTL }));
}

export function readStoreReturn(raw: string | null, now = Date.now()): StoreReturn | null {
  if (!raw) return null;
  try {
    const { href, expires } = JSON.parse(raw);
    if (typeof href !== "string" || !ALLOWED.test(href) || !(expires > now)) return null;
    return { href, label: href.startsWith("/ai-image") ? "그림 그리러 가기" : "후원하러 가기" };
  } catch {
    return null;
  }
}

/** 버튼을 누르는 자리에서 쓴다. 저장소를 못 쓰면 결제 뒤 홈으로 간다. */
export function rememberStoreReturn() {
  try { saveStoreReturn(location.pathname + location.search, sessionStorage); } catch { /* 저장소 미허용 */ }
}

export function storedReturn() {
  try { return sessionStorage.getItem(STORE_KEY); } catch { return null; }
}

export function forgetStoreReturn() {
  try { sessionStorage.removeItem(STORE_KEY); } catch { /* 저장소 미허용 */ }
}
