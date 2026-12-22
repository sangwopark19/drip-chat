/** 같은 탭에서 앱 실행에 실패한 직후만 웹 로그인을 먼저 제안한다. 인증값·주소·계정은 저장하지 않는다. */
const KEY = "drip.kakao.webUntil";
const WINDOW = 10 * 60_000;
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function rememberKakaoFailure(store?: StorageLike, now = Date.now()) {
  try { (store ?? window.sessionStorage).setItem(KEY, String(now + WINDOW)); } catch { /* 화면 상태만 유지 */ }
}

export function preferKakaoWeb(store?: StorageLike, now = Date.now()) {
  try {
    const tab = store ?? window.sessionStorage;
    const raw = tab.getItem(KEY);
    if (!raw) return false;
    const remaining = Number(raw) - now;
    if (remaining > 0 && remaining <= WINDOW) return true;
    tab.removeItem(KEY);
  } catch { /* 저장소를 차단한 경우 */ }
  return false;
}
