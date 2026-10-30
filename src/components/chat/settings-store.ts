"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { OutputLanguage, OutputMultiplier, ThinkingEffort } from "@/lib/config";

export type TextSize = "sm" | "md" | "lg";

export type DeviceChatSettings = {
  /** 출력량 배수. 고르지 않았으면(undefined) 캐릭터 권장 최대 출력량을 따른다 */
  outputMultiplier?: OutputMultiplier;
  /** 생각 단계. 고르지 않았으면(undefined) 캐릭터 권장값을 따른다 */
  thinkingEffort?: ThinkingEffort;
  memoryLimit: number;
  textSize: TextSize;
  autoScroll: boolean;
  language: OutputLanguage;
  /** 장면 이미지 생성 확인 창을 다시 보지 않기 */
  skipImageConfirm: boolean;
  /** 권장 모델 적용 안내를 이미 본 캐릭터 */
  recommendedSeen: string[];
};

type ChatSettings = DeviceChatSettings & {
  set: (patch: Partial<DeviceChatSettings>) => void;
  reset: () => void;
};

export const DEFAULT_CHAT_SETTINGS: DeviceChatSettings = {
  outputMultiplier: undefined,
  thinkingEffort: undefined,
  memoryLimit: 40,
  textSize: "md",
  autoScroll: true,
  language: "ko",
  skipImageConfirm: false,
  recommendedSeen: [],
};

/** 기기별 채팅 환경설정 (localStorage). 채팅방 설정과 /settings/chat이 같은 값을 쓴다. */
export const useChatSettings = create<ChatSettings>()(
  persist(
    (set) => ({
      ...DEFAULT_CHAT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set({ ...DEFAULT_CHAT_SETTINGS, recommendedSeen: [] }),
    }),
    // SSR과 첫 렌더를 기본값으로 맞추고, 마운트 후 rehydrate() 한다.
    // version 1(2026-10-30): 답변 길이 단계(outputLevel)·생각 수준(thinkingLevel)을 출력량 배수·생각 단계로 바꾸며 이전 값은 버린다
    // (캐릭터 권장값을 따르는 기본 상태로 돌아간다).
    {
      name: "drip-chat-settings",
      skipHydration: true,
      version: 1,
      migrate: (persisted, version) => {
        const state = { ...(persisted as Record<string, unknown>) };
        if (version < 1) {
          delete state.outputLevel;
          delete state.thinkingLevel;
        }
        return state as unknown as ChatSettings;
      },
    },
  ),
);

export const TEXT_SIZE_CLASS: Record<TextSize, string> = {
  sm: "text-[13px] leading-6",
  md: "text-[15px] leading-7",
  lg: "text-[17px] leading-8",
};
