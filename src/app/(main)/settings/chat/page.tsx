import type { Metadata } from "next";
import { DeviceSettingsCard } from "@/components/chat/device-settings-card";
import { SettingsPage } from "@/components/settings/settings-shell";

export const metadata: Metadata = { title: "채팅방 기본 설정" };

export default function ChatSettingsPage() {
  return (
    <SettingsPage title="채팅방 기본 설정" description="출력량·생각·출력 언어·글자 크기 같은 대화 기본값을 정해요. 이 기기에 저장돼요.">
      <DeviceSettingsCard />
    </SettingsPage>
  );
}
