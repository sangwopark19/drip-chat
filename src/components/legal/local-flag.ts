"use client";

import { useSyncExternalStore } from "react";

/*
 * localStorage에 저장한 한 줄짜리 값(동의·확인 여부)을 hydration 없이 안전하게 읽는다.
 * 서버 렌더와 첫 렌더에서는 "pending"을 돌려주므로 배너·다이얼로그가 깜빡이지 않는다.
 * 사파리 비공개 모드처럼 저장소를 쓸 수 없으면 이번 방문 동안만 메모리에 기억한다.
 */

const listeners = new Set<() => void>();
const memory = new Map<string, string>();

function subscribe(callback: () => void) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

export function readLocalFlag(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

export function writeLocalFlag(key: string, value: string) {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 저장소를 쓸 수 없으면 메모리 값만 쓴다.
  }
  listeners.forEach((l) => l());
}

/** 저장된 값. 서버·hydration 중에는 "pending" */
export function useLocalFlag(key: string): string | null | "pending" {
  return useSyncExternalStore(
    subscribe,
    () => readLocalFlag(key),
    () => "pending" as const,
  );
}
