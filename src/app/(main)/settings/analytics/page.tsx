import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AnalyticsSettings } from "@/components/legal/analytics-settings";
import { SETTINGS_CARD, SettingsPage } from "@/components/settings/settings-shell";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "방문 분석" };

/** 방문 분석 켜기·끄기. 브라우저마다 저장하는 값이라 로그인하지 않아도 쓸 수 있다(쿠키 정책 페이지에도 같은 스위치가 있다). */
export default function AnalyticsSettingsPage() {
  return (
    <SettingsPage title="방문 분석" description="화면을 고치려고 모으는 이용 기록이에요. 원하지 않으면 끌 수 있어요.">
      {/* 쿠키 정책 페이지와 같은 스위치다. 문구는 그대로 두고 설정 화면의 흰 카드로만 감싼다 */}
      <AnalyticsSettings className={cn("rounded-2xl p-5 sm:p-6", SETTINGS_CARD)} />
      <div className="flex flex-col gap-1.5 px-1">
        <Link href="/policy/privacy" className="flex w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          모으는 항목과 보관 기간(개인정보처리방침) <ChevronRight className="size-3.5" />
        </Link>
        <Link href="/policy/cookies" className="flex w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          쿠키 정책 <ChevronRight className="size-3.5" />
        </Link>
      </div>
    </SettingsPage>
  );
}
