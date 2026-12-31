import type { Metadata } from "next";
import { DeviceSettingsCard } from "@/components/chat/device-settings-card";
import { SettingsPage } from "@/components/settings/settings-shell";

export const metadata: Metadata = { title: "채팅방 기본 설정" };

export default function ChatSettingsPage() {
  return (
    <SettingsPage title="채팅방 기본 설정" description="이 기기의 모든 대화에 적용돼요.">
      <DeviceSettingsCard />
    </SettingsPage>
  );
}
