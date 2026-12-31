"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { THEME_BACKGROUND } from "@/lib/web-app";

const noSubscribe = () => () => {};

/** 상태 표시줄 색을 아른 화면 테마에 맞춘다. 테마를 읽기 전에는 기본인 어두운 색을 쓴다 */
export function ThemeColor() {
  const { resolvedTheme } = useTheme();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return <meta name="theme-color" content={hydrated && resolvedTheme === "light" ? THEME_BACKGROUND.light : THEME_BACKGROUND.dark} />;
}
