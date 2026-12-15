import { regexes } from "zod/mini";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import { couponCode, couponHref } from "@/components/store/coupon-link";
import { safeNext, withNext } from "./safe-next";

/** 유입 출처만으로 일반 브라우저의 Google 버튼을 가리지 않는다. UA는 화면 안내에만 쓴다. */
export function isInAppBrowser(userAgent: string | null) {
  if (!userAgent) return false;
  if (/TikTok|musical_ly|\btrill[\/_]|BytedanceWebview|Pangle|Pangolin|Twitter(?:Android| for |\/)|\bX(?:Android| for |\/\d)/i.test(userAgent)) return true;
  if (/KAKAOTALK|Instagram|FBAN|FBAV|NAVER\(inapp|DaumApps|\bLine\//i.test(userAgent)) return true;
  if (/;\s*wv\b|\bWebView\b/i.test(userAgent)) return true;
  return /iPhone|iPad|iPod/.test(userAgent) && /AppleWebKit/.test(userAgent)
    && !/Safari\/|CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//.test(userAgent);
}

export function couponTarget(next: string) {
  const url = new URL(safeNext(next), "https://drip.invalid");
  const tabs = url.searchParams.getAll("tab");
  const codes = url.searchParams.getAll("coupon");
  if (url.pathname !== "/store" || codes.length !== 1 || tabs.length > 1) return;
  if (tabs.length && tabs[0] !== "rewards" && tabs[0] !== "reward") return;
  return couponCode(codes[0]);
}

/** authCharacter의 비로그인 접근 확인에 더해, 링크 공개·숨김·비공식 작품은 외부 주소에서 뺀다. */
export function publicOfficialId(character: Pick<CharacterWithMeta, "id" | "visibility" | "moderation" | "isOfficial" | "isAdult">) {
  if (!character.isOfficial || character.isAdult || character.visibility !== "public" || character.moderation !== "ok") return;
  return character.id;
}

/** 검증된 공개 작품의 상세 주소만 새로 만든다. 원래 next의 쿼리·해시·대화 시작 표는 옮기지 않는다. */
export function browserEntryPath(mode: "login" | "signup", next: string, officialId?: string) {
  const path = mode === "signup" ? "/signup" : "/login";
  const code = couponTarget(next);
  if (code) return withNext(path, code === "AREUNXMAS" ? couponHref(code) : "/store?tab=rewards");
  return officialId && regexes.uuid().test(officialId) ? withNext(path, `/character/${officialId}`) : path;
}
