"use client";

import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { settingSaved } from "@/components/settings/save";
import { SettingsCard } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { DeviceSettingsFields, SwitchRow } from "./settings-fields";
import { useChatSettings } from "./settings-store";

/** /settings/chat: 이 기기의 채팅 기본값 (채팅방 설정 패널과 같은 저장소) */
export function DeviceSettingsCard() {
  const settings = useChatSettings();
  useEffect(() => {
    let left = false;
    let stop = () => {};
    // 저장해 둔 값을 읽어 온 뒤부터, 바꿀 때마다 저장됐다고 알린다.
    void Promise.resolve(useChatSettings.persist.rehydrate()).then(() => {
      if (!left) stop = useChatSettings.subscribe(() => settingSaved());
    });
    return () => {
      left = true;
      stop();
    };
  }, []);

  return (
    <>
      <SettingsCard>
        <DeviceSettingsFields />
      </SettingsCard>

      <SettingsCard>
        <SwitchRow
          id="image-confirm"
          label="장면 이미지 만들기 전에 확인"
          hint="끄면 이미지 버튼을 누르는 즉시 만들고 크라운이 차감돼요."
          checked={!settings.skipImageConfirm}
          onCheckedChange={(v) => settings.set({ skipImageConfirm: !v })}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
          <p className="text-sub text-muted-foreground">모든 값을 처음 상태로 되돌려요.</p>
          <Button
            variant="outline"
            size="lg"
            className="px-4"
            onClick={() => {
              settings.reset();
              settingSaved("채팅 설정을 기본값으로 되돌렸어요");
            }}
          >
            <RotateCcw /> 기본값으로
          </Button>
        </div>
      </SettingsCard>

      <p className="text-sub break-keep text-muted-foreground">
        대화 모드·말풍선 색·로어북 개수처럼 대화방마다 다른 설정은 대화방 정보의 &lsquo;설정&rsquo;에서 바꿔요.
      </p>
    </>
  );
}
