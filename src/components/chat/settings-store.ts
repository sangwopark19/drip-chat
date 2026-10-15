"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { OutputLevel, ThinkingLevel } from "@/lib/config";

export type TextSize = "sm" | "md" | "lg";

type ChatSettings = {
  outputLevel: OutputLevel;
  thinkingLevel: ThinkingLevel;
  memoryLimit: number;
  textSize: TextSize;
  autoScroll: boolean;
  set: (patch: Partial<Omit<ChatSettings, "set">>) => void;
};

/** 기기별 채팅 환경설정 (localStorage) */
export const useChatSettings = create<ChatSettings>()(
  persist(
    (set) => ({
      outputLevel: 2,
      thinkingLevel: "none",
      memoryLimit: 40,
      textSize: "md",
      autoScroll: true,
      set: (patch) => set(patch),
    }),
    // SSR과 첫 렌더를 기본값으로 맞추고, 마운트 후 rehydrate() 한다.
    { name: "drip-chat-settings", skipHydration: true },
  ),
);

export const TEXT_SIZE_CLASS: Record<TextSize, string> = {
  sm: "text-[13px] leading-6",
  md: "text-[15px] leading-7",
  lg: "text-[17px] leading-8",
};
