import { withNext } from "@/components/auth/safe-next";

/** 인증을 마치고 설정을 켜는 한 번의 동작으로 돌아갈 수 있는 곳만 허용한다. */
export function adultDestination(path: string | null) {
  return path === "/adult" || (path && /^\/character\/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(path))
    ? path : null;
}

export function adultEntryHref(destination: string, guest: boolean) {
  const settings = `/settings/safety?next=${encodeURIComponent(adultDestination(destination) ?? "/adult")}`;
  return guest ? withNext("/login", settings) : settings;
}
