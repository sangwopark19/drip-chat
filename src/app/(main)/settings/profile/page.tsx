import { Suspense } from "react";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { GENDER_OPTIONS, type GenderValue } from "@/components/me/limits";
import { ProfileForm } from "@/components/me/profile-form";
import { SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { db } from "@/db";
import { user } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "기본 프로필" };

export default function ProfileSettingsPage() {
  return (
    <SettingsPage title="기본 프로필">
      <Suspense fallback={<SettingsSkeleton />}>
        <ProfileSettings />
      </Suspense>
    </SettingsPage>
  );
}

async function ProfileSettings() {
  const me = await requireUser("/settings/profile");
  const [row] = await db
    .select({ birthDate: user.birthDate, gender: user.gender, profileDetail: user.profileDetail })
    .from(user)
    .where(eq(user.id, me.id));
  const gender = (GENDER_OPTIONS.some((g) => g.value === row?.gender) ? row?.gender : "") as GenderValue;
  return (
    <ProfileForm
      image={me.image}
      profile={{ name: me.name, bio: me.bio }}
      info={{ birthDate: row?.birthDate ?? null, gender, profileDetail: row?.profileDetail ?? "" }}
      today={kstDay()}
    />
  );
}
