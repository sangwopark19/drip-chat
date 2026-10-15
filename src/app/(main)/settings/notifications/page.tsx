import { Suspense } from "react";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { MarketingConsent, NotificationPrefs } from "@/components/settings/notification-settings";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { db } from "@/db";
import { user } from "@/db/schema";
import { NOTIFICATION_TYPES, type NotificationType } from "@/lib/notifications";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "알림 설정" };

export default function NotificationSettingsPage() {
  return (
    <SettingsPage title="알림 설정" description="받고 싶은 알림만 골라 받을 수 있어요. 끈 알림은 알림 센터에도 쌓이지 않아요.">
      <Suspense fallback={<SettingsSkeleton />}>
        <NotificationSettingsContent />
      </Suspense>
    </SettingsPage>
  );
}

async function NotificationSettingsContent() {
  const me = await requireUser("/settings/notifications");
  const [row] = await db
    .select({
      prefs: user.notificationPrefs,
      marketing: user.marketingConsent,
      night: user.nightConsent,
      changedAt: user.marketingConsentAt,
    })
    .from(user)
    .where(eq(user.id, me.id));
  const prefs = row?.prefs ?? {};
  const items = (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).map((type) => ({
    type,
    label: NOTIFICATION_TYPES[type].label,
    description: NOTIFICATION_TYPES[type].description,
    optional: NOTIFICATION_TYPES[type].optional,
    enabled: prefs[type] !== false,
  }));

  return (
    <>
      <SettingsCard title="서비스 알림">
        <NotificationPrefs items={items} />
      </SettingsCard>
      <SettingsCard
        title="광고성 정보 수신"
        description="동의하지 않아도 서비스는 그대로 이용할 수 있어요. 바꾸면 처리 결과를 알림으로 알려 드려요."
      >
        <MarketingConsent
          initial={{
            marketing: row?.marketing ?? false,
            night: row?.night ?? false,
            changedAt: row?.changedAt?.toISOString() ?? null,
          }}
        />
      </SettingsCard>
    </>
  );
}
