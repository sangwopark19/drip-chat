import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { desc, eq } from "drizzle-orm";
import { AdultToggle, AdultVerification } from "@/components/settings/safety-settings";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { db } from "@/db";
import { adultVerifications } from "@/db/schema";
import { HIDDEN_ADULT_PAGE_TITLE } from "@/lib/adult-content";
import { kstDay } from "@/lib/points";
import { requireUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  // 성인 콘텐츠를 숨기는 중에는 브라우저 제목에도 세이프티 필터를 남기지 않는다.
  return { title: (await isAdultContentVisible()) ? "세이프티 필터" : HIDDEN_ADULT_PAGE_TITLE };
}

/** 제목·설명도 숨김 여부를 확인한 뒤 그린다(숨기는 중이면 첫 화면에도 세이프티 필터 안내가 나오지 않는다). */
export default function SafetySettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
          <SettingsSkeleton />
        </div>
      }
    >
      <SafetyContent />
    </Suspense>
  );
}

async function SafetyContent() {
  const me = await requireUser("/settings/safety");
  // 사이트가 성인 콘텐츠를 숨기는 중에는 성인 인증·성인작 보기 메뉴가 없는 것으로 보인다.
  if (!me.adultContentVisible) notFound();
  const [latest] = await db
    .select({
      status: adultVerifications.status,
      birthYear: adultVerifications.birthYear,
      note: adultVerifications.note,
      createdAt: adultVerifications.createdAt,
      reviewedAt: adultVerifications.reviewedAt,
    })
    .from(adultVerifications)
    .where(eq(adultVerifications.userId, me.id))
    .orderBy(desc(adultVerifications.createdAt))
    .limit(1);

  return (
    <SettingsPage
      title="세이프티 필터"
      description="세이프티 필터가 켜져 있으면 성인 캐릭터와 민감한 콘텐츠가 목록과 검색에 보이지 않아요."
    >
      <SettingsCard title="성인작 보기">
        <AdultToggle initial={me.showAdult} adultVerified={me.adultVerified} />
      </SettingsCard>
      <SettingsCard title="성인 인증" description="성인 캐릭터와 대화하려면 만 19세 이상임을 확인받아야 해요.">
        <AdultVerification
          adultVerified={me.adultVerified}
          thisYear={Number(kstDay().slice(0, 4))}
          latest={
            latest
              ? {
                  status: latest.status,
                  birthYear: latest.birthYear,
                  note: latest.note,
                  createdAt: latest.createdAt.toISOString(),
                  reviewedAt: latest.reviewedAt?.toISOString() ?? null,
                }
              : null
          }
        />
      </SettingsCard>
      <p className="rounded-xl border border-border/70 bg-muted/20 p-3.5 text-[11px] leading-relaxed text-muted-foreground">
        성인 캐릭터는 청소년유해매체물로서 「정보통신망 이용촉진 및 정보보호 등에 관한 법률」 및 「청소년 보호법」에 따라 19세
        미만의 청소년이 이용할 수 없어요. 자세한 내용은{" "}
        <Link href="/policy/youth" className="underline hover:text-foreground">
          청소년 보호 정책
        </Link>
        에서 확인할 수 있어요.
      </p>
    </SettingsPage>
  );
}
