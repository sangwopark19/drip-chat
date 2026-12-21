import type { RoomReading } from "./room-reading";

export const READING_TTL = 45 * 60_000;
const STORAGE_KEY = "areun.checkout.reading.v1";
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Reading = RoomReading & { rejected?: string };
export type CheckoutReturn = { slot: string; test: boolean; outcome: "success" | "cancel" | "fail" };
const utf8 = new TextEncoder();

function keyFrom(secret: string) {
  return crypto.subtle.importKey("raw", Uint8Array.from(atob(secret), c => c.charCodeAt(0)), "AES-GCM", false, ["encrypt", "decrypt"]);
}

/**
 * 카드사로 떠나기 직전에만 현재 탭에 하나 둔다. 주문 번호, 회원·방 번호, 키, 초안 원문은 저장하지 않는다.
 * 계정과 방에 종속된 키는 서버가 소유권과 접근을 확인한 채팅 화면에서만 받는다.
 */
export async function saveCheckoutReading(secret: string, slot: string, reading: Reading, store: StorageLike = sessionStorage, now = Date.now()) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const expires = now + READING_TTL;
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(slot) }, await keyFrom(secret),
    utf8.encode(JSON.stringify({ ...reading, expires })),
  );
  store.setItem(STORAGE_KEY, JSON.stringify({ iv: [...iv], data: [...new Uint8Array(data)], slot, expires }));
}

export function discardCheckoutReading() {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* 저장소 미허용 */ }
}

/** 결과 화면에서 그 주문의 ‘이어서 대화하기’를 직접 누른 경우에만 복원한다. */
export function armCheckoutReading(result: CheckoutReturn, store: StorageLike, now = Date.now()) {
  const raw = store.getItem(STORAGE_KEY);
  if (!raw) return;
  const saved = JSON.parse(raw);
  if (saved.expires <= now) store.removeItem(STORAGE_KEY);
  else if (saved.slot === result.slot) store.setItem(STORAGE_KEY, JSON.stringify({ ...saved, outcome: result.outcome, test: result.test }));
}

export async function takeCheckoutReading(secret: string, store: StorageLike, now = Date.now()) {
  const raw = store.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const { iv, data, slot, expires, outcome, test } = JSON.parse(raw);
    if (!outcome && expires > now) return null;
    store.removeItem(STORAGE_KEY);
    if (expires <= now || !["success", "cancel", "fail"].includes(outcome)) return null;
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: Uint8Array.from(iv), additionalData: utf8.encode(slot) }, await keyFrom(secret), Uint8Array.from(data),
    );
    const reading = JSON.parse(new TextDecoder().decode(bytes)) as Reading & { expires: number };
    if (reading.expires !== expires || expires > now + READING_TTL) return null;
    return { reading, test: test === true, outcome: outcome as CheckoutReturn["outcome"] };
  } catch {
    store.removeItem(STORAGE_KEY);
    return null;
  }
}
