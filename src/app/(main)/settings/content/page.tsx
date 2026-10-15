import { Suspense } from "react";
import type { Metadata } from "next";
import { Info } from "lucide-react";
import { ContentSettings } from "@/components/me/content-settings";
import type { PreferredGender } from "@/components/me/limits";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "콘텐츠 기본 설정" };

export default function ContentSettingsPage() {
  return (
    <SettingsPage title="콘텐츠 기본 설정" description="홈과 랭킹에서 먼저 보여 줄 캐릭터를 정할 수 있어요.">
      <Suspense fallback={<SettingsSkeleton blocks={1} />}>
        <ContentSettingsContent />
      </Suspense>
    </SettingsPage>
  );
}

async function ContentSettingsContent() {
  const me = await requireUser("/settings/content");
  const preferredGender = (
    ["all", "female", "male"].includes(me.preferredGender) ? me.preferredGender : "all"
  ) as PreferredGender;
  return (
    <>
      <SettingsCard title="내가 찾는 콘텐츠">
        <ContentSettings initial={{ preferredGender, showAdult: me.showAdult }} adultVerified={me.adultVerified} show="gender" />
      </SettingsCard>
      <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-px size-3.5 shrink-0" />
        검색 결과와 캐릭터 상세, 팔로우한 크리에이터의 작품처럼 일부 화면에는 이 설정이 적용되지 않아요.
      </p>
    </>
  );
}
