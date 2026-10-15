import { Suspense } from "react";
import type { Metadata } from "next";
import { ContentSettings } from "@/components/me/content-settings";
import type { PreferredGender } from "@/components/me/limits";
import { LogoutButton } from "@/components/me/logout-button";
import { ProfileForm } from "@/components/me/profile-form";
import { QuickLinks } from "@/components/me/quick-links";
import { Section } from "@/components/me/section";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "마이페이지" };

export default function MePage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-xl font-bold">마이페이지</h1>
      <Suspense fallback={<MeSkeleton />}>
        <MeContent />
      </Suspense>
    </div>
  );
}

async function MeContent() {
  const me = await requireUser("/me");
  const preferredGender = (["all", "female", "male"].includes(me.preferredGender) ? me.preferredGender : "all") as PreferredGender;
  return (
    <>
      <Section title="프로필" description="다른 사람에게 보이는 프로필이에요. 소개는 내 크리에이터 페이지에 표시돼요.">
        <ProfileForm profile={{ name: me.name, bio: me.bio, image: me.image }} />
      </Section>

      <Section title="콘텐츠 설정" description="홈과 랭킹에서 먼저 보여 줄 캐릭터를 정할 수 있어요.">
        <ContentSettings initial={{ preferredGender, showAdult: me.showAdult }} adultVerified={me.adultVerified} />
      </Section>

      <Section title="바로가기">
        <QuickLinks userId={me.id} points={me.points} isAdmin={me.role === "admin"} />
      </Section>

      <Section title="계정">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">로그인 이메일</span>
            <span className="truncate text-sm font-medium">{me.email}</span>
          </div>
          <LogoutButton />
        </div>
      </Section>
    </>
  );
}

function MeSkeleton() {
  return (
    <>
      <Skeleton className="h-56 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
      <Skeleton className="h-48 w-full rounded-2xl" />
    </>
  );
}
