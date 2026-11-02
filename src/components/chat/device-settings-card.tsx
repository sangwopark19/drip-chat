"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { SettingsCard } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { DeviceSettingsFields, SwitchRow } from "./settings-fields";
import { useChatSettings } from "./settings-store";

/** /settings/chat: 이 기기의 채팅 기본값 (채팅방 설정 패널과 같은 저장소) */
export function DeviceSettingsCard() {
  const settings = useChatSettings();
  useEffect(() => {
    void useChatSettings.persist.rehydrate();
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <SettingsCard
        title="대화 기본값"
        description="이 기기의 모든 대화에 적용돼요. 출력량·생각을 고르지 않으면 캐릭터마다 제작자 권장값을 따라요."
      >
        <DeviceSettingsFields />
      </SettingsCard>

      <SettingsCard title="안내·확인">
        <div className="flex flex-col gap-4">
          <SwitchRow
            id="image-confirm"
            label="장면 이미지 만들기 전에 확인"
            hint="끄면 이미지 버튼을 누르는 즉시 만들고 크라운이 차감돼요."
            checked={!settings.skipImageConfirm}
            onCheckedChange={(v) => settings.set({ skipImageConfirm: !v })}
          />
          <Separator />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">모든 값을 처음 상태로 되돌려요.</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                settings.reset();
                toast.success("채팅 설정을 기본값으로 되돌렸어요");
              }}
            >
              <RotateCcw /> 기본값으로
            </Button>
          </div>
        </div>
      </SettingsCard>

      <p className="px-1 text-xs leading-relaxed text-muted-foreground">
        대화 모드·말풍선 색·유저 사칭·이미지·로어북 개수처럼 대화방마다 다른 설정은 대화방 메뉴의 &lsquo;채팅방 설정&rsquo;에서 바꿀 수 있어요.
      </p>
    </div>
  );
}
