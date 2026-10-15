import { Suspense } from "react";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { GENDER_OPTIONS, type GenderValue } from "@/components/me/limits";
import { ProfileForm } from "@/components/me/profile-form";
import { BasicInfoForm } from "@/components/settings/basic-info-form";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { db } from "@/db";
import { user } from "@/db/schema";
import { kstDay } from "@/lib/points";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "기본 프로필" };

export default function ProfileSettingsPage() {
  return (
    <SettingsPage title="기본 프로필" description="닉네임과 사진은 크리에이터 페이지와 댓글에 보여요.">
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
    <>
      <SettingsCard title="프로필" description="소개는 내 크리에이터 페이지에 표시돼요.">
        <ProfileForm profile={{ name: me.name, bio: me.bio, image: me.image }} />
      </SettingsCard>
      <SettingsCard title="기본 정보" description="캐릭터와 대화할 때 나를 어떻게 소개할지 정해요.">
        <BasicInfoForm
          initial={{ birthDate: row?.birthDate ?? null, gender, profileDetail: row?.profileDetail ?? "" }}
          today={kstDay()}
        />
      </SettingsCard>
    </>
  );
}
