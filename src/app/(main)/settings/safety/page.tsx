import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { safeNext } from "@/components/auth/safe-next";
import { PageFrame } from "@/components/layout/page-header";
import { AdultToggle, AdultVerification } from "@/components/settings/safety-settings";
import { SettingsCard, SettingsPage, SettingsSkeleton } from "@/components/settings/settings-shell";
import { adultDestination } from "@/lib/adult-entry";
import { HIDDEN_ADULT_PAGE_TITLE } from "@/lib/adult-content";
import { canStartAdultVerification, VERIFY_RESULTS, type VerifyResult } from "@/lib/identity/policy";
import { activeIdentityProvider } from "@/lib/identity/providers";
import { requireUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  // 성인 콘텐츠를 숨기는 중에는 브라우저 제목에도 세이프티 필터를 남기지 않는다.
  return { title: (await isAdultContentVisible()) ? "세이프티 필터" : HIDDEN_ADULT_PAGE_TITLE };
}

/** 제목·설명도 숨김 여부를 확인한 뒤 그린다(숨기는 중이면 첫 화면에도 세이프티 필터 안내가 나오지 않는다). */
export default function SafetySettingsPage(props: PageProps<"/settings/safety">) {
  return (
    <Suspense
      fallback={
        <PageFrame width="read" className="gap-4">
          <SettingsSkeleton />
        </PageFrame>
      }
    >
      <SafetyContent searchParams={props.searchParams} />
    </Suspense>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function SafetyContent({ searchParams }: { searchParams: PageProps<"/settings/safety">["searchParams"] }) {
  const me = await requireUser("/settings/safety");
  // 사이트가 성인 콘텐츠를 숨기는 중에는 성인 인증·성인작 보기 메뉴가 없는 것으로 보인다.
  if (!me.adultContentVisible) notFound();
  const sp = await searchParams;
  const verify = first(sp.verify);
  const result = (VERIFY_RESULTS as readonly string[]).includes(verify ?? "") ? (verify as VerifyResult) : null;
  // 성인 화면에서 넘어왔으면 인증을 마친 뒤 그 화면으로 돌아갈 수 있게 한다.
  const next = safeNext(first(sp.next));
  const backTo = next === "/" || next.startsWith("/settings/safety") ? null : next;
  const destination = adultDestination(backTo);
  // 인증을 마쳤으면 이 화면에 세워 두지 않고 보던 작품이나 대화방을 바로 연다.
  if (backTo && me.adultVerified && (destination || result === "verified")) redirect(backTo);
  const provider = activeIdentityProvider();

  const about =
    "세이프티 필터를 켜면 성인용 본문과 대화를 숨겨요. 웹 홈과 상세에는 전체 이용가로 심사한 표지·제목·소개가 보일 수 있어요.";

  // 이 화면의 할 일은 스위치라 제목 바로 아래에 둔다. 스위치가 없을 때(성인 화면에서 넘어온 인증 전 회원)는 설명이 먼저 온다.
  return (
    <SettingsPage title="세이프티 필터" description={destination ? about : undefined}>
      {!destination && (
        <>
          <AdultToggle initial={me.showAdult} adultVerified={me.adultVerified} />
          <p className="text-sub break-keep text-muted-foreground">{about}</p>
        </>
      )}
      <SettingsCard
        title="성인 인증"
        description={`성인 캐릭터와 대화하려면 휴대폰 본인확인으로 만 19세 이상임을 확인해야 해요. 1년마다 다시 확인해요.${
          // lib/identity/verify.ts의 opensAdult와 같은 조건
          destination || !me.adultVerifiedAt ? " 인증을 마치면 성인작 보기가 켜져요. 세이프티 필터에서 언제든 끌 수 있어요." : ""
        }`}
      >
        <AdultVerification
          verified={me.adultVerified}
          verifiedAt={me.adultVerifiedAt?.toISOString() ?? null}
          until={me.adultVerifiedUntil?.toISOString() ?? null}
          canStart={canStartAdultVerification(me.adultVerifiedAt)}
          available={Boolean(provider)}
          providerLabel={provider?.label ?? null}
          result={result}
          returnTo={backTo ? `/settings/safety?next=${encodeURIComponent(backTo)}` : "/settings/safety"}
        />
      </SettingsCard>
      {backTo && !destination && !me.adultVerified && (
        <Link href={backTo} className="inline-flex min-h-11 items-center justify-center text-body font-medium text-muted-foreground underline underline-offset-4">
          나중에 인증하고 보던 화면으로 돌아가기
        </Link>
      )}
      <p className="text-label leading-relaxed text-muted-foreground">
        성인 캐릭터는 청소년유해매체물로서 「정보통신망 이용촉진 및 정보보호 등에 관한 법률」 및 「청소년 보호법」에 따라 19세
        미만의 청소년이 이용할 수 없어요. 휴대폰으로 만 19세 이상인지와 중복 인증 여부를 확인해요. 성인 인증을 마치면
        작품 제작과 현금 정산을 위한 본인인증도 인정해요. 인증에 사용한 이름·생년월일·휴대폰 번호는 저장하지 않아요. 자세한 내용은{" "}
        <Link href="/policy/youth" className="underline underline-offset-2 hover:text-foreground">
          청소년 보호 정책
        </Link>
        에서 확인할 수 있어요.
      </p>
    </SettingsPage>
  );
}
