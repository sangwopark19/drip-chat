import { Suspense } from "react";
import type { Metadata } from "next";
import { Info } from "lucide-react";
import { ContentSettings } from "@/components/me/content-settings";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { pairingFilterOf } from "@/lib/pairing";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "콘텐츠 기본 설정" };

export default function ContentSettingsPage() {
  return (
    <SettingsPage title="콘텐츠 기본 설정" description="홈 추천에서 먼저 보여 줄 캐릭터를 정할 수 있어요.">
      <Suspense fallback={<SettingsSkeleton blocks={1} />}>
        <ContentSettingsContent />
      </Suspense>
    </SettingsPage>
  );
}

async function ContentSettingsContent() {
  const me = await requireUser("/settings/content");
  return (
    <>
      <SettingsCard title="내가 찾는 콘텐츠">
        <ContentSettings
          initial={{ preferredPairing: pairingFilterOf(me.preferredPairing), showAdult: me.showAdult }}
          adultVerified={me.adultVerified}
          show="pairing"
        />
      </SettingsCard>
      <p className="flex items-start gap-1.5 text-sub break-keep text-muted-foreground">
        <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        검색 결과와 캐릭터 상세, 팔로우한 제작자의 작품처럼 일부 화면에는 이 설정이 적용되지 않아요.
      </p>
    </>
  );
}
