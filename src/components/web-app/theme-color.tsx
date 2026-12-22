"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { THEME_BACKGROUND } from "@/lib/web-app";

const noSubscribe = () => () => {};

/** 상태 표시줄 색을 아른 화면 테마에 맞춘다. 테마를 읽기 전에는 기기 설정을 따른다 */
export function ThemeColor() {
  const { resolvedTheme } = useTheme();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  if (hydrated) return <meta name="theme-color" content={resolvedTheme === "dark" ? THEME_BACKGROUND.dark : THEME_BACKGROUND.light} />;
  return (
    <>
      <meta name="theme-color" media="(prefers-color-scheme: light)" content={THEME_BACKGROUND.light} />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content={THEME_BACKGROUND.dark} />
    </>
  );
}
