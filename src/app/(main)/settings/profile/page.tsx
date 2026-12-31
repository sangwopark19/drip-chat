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
import { countMyWork } from "@/lib/queries/creator";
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
  const [[row], work] = await Promise.all([
    db
      .select({ birthDate: user.birthDate, gender: user.gender, profileDetail: user.profileDetail })
      .from(user)
      .where(eq(user.id, me.id)),
    countMyWork(me.id),
  ]);
  // 만든 작품이 없는 독자에게는 제작자 페이지 이야기를 하지 않는다.
  const creator = work.characters + work.drafts > 0;
  const gender = (GENDER_OPTIONS.some((g) => g.value === row?.gender) ? row?.gender : "") as GenderValue;
  return (
    <>
      <SettingsCard title="프로필"
        description={creator ? "닉네임과 사진은 댓글과 제작자 페이지에, 소개는 제작자 페이지에 보여요." : "닉네임과 사진은 댓글에 보여요."}>
        <ProfileForm profile={{ name: me.name, bio: me.bio, image: me.image }} creator={creator} />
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
