import { withNext } from "@/components/auth/safe-next";

/** 성인 작품을 보려고 성인 인증 화면에 온 경우의 돌아갈 곳. 작품 상세와 목록만 허용한다. */
export function adultDestination(path: string | null) {
  return path === "/adult" || (path && /^\/character\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(path))
    ? path : null;
}

/** 성인 인증 화면. 인증을 마치거나 미루면 back으로 돌아간다. */
export function adultCheckPath(back: string) {
  return `/settings/safety?next=${encodeURIComponent(back)}`;
}

export function adultEntryHref(destination: string, guest: boolean) {
  const settings = adultCheckPath(adultDestination(destination) ?? "/adult");
  return guest ? withNext("/login", settings) : settings;
}
