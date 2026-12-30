import { withNext } from "@/components/auth/safe-next";

/** 인증을 마치고 설정을 켜는 한 번의 동작으로 돌아갈 수 있는 곳만 허용한다. */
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
