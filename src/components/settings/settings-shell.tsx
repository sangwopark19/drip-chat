import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

/*
 * 설정 화면(/settings/*) 공통 틀. 마이페이지·상점과 같은 결로 흰 카드(얇은 테두리·옅은 그림자)에 명조 카드 제목을 쓴다.
 * 카드 안에는 상자를 다시 두지 않고, 항목은 가는 선으로 나눈 줄(SettingsItem)로 놓는다.
 */

/**
 * 흰 카드 바탕 (홈 home-sections.tsx CARD와 같은 값).
 * 클라이언트 컴포넌트(채팅방 기본값 카드)도 이 파일을 불러오므로 홈 섹션 파일을 끌어오지 않게 값을 따로 둔다.
 */
export const SETTINGS_CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

/** 설정 화면 바깥 틀(명조 변수 + 폭). 세이프티 필터 스켈레톤처럼 SettingsPage 밖에서도 같은 폭을 쓴다 */
export const SETTINGS_FRAME = cn(homeSerif.variable, "mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8 lg:gap-6");

/** 설정 하위 화면 공통 틀: 뒤로 가기 + 제목 + 설명. (동기 컴포넌트, 데이터는 children의 Suspense 안에서 읽는다) */
export function SettingsPage({
  title,
  description,
  back = { href: "/settings", label: "설정" },
  children,
}: {
  title: string;
  description?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className={SETTINGS_FRAME}>
      <div className="flex flex-col gap-1.5">
        <Link href={back.href} className="-my-2.5 -ml-0.5 flex w-fit items-center gap-0.5 py-2.5 text-[13px] text-muted-foreground hover:text-foreground">
          <ChevronLeft aria-hidden className="size-4" /> {back.label}
        </Link>
        <h1 className="text-xl font-bold lg:text-2xl">{title}</h1>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** 설정 화면 카드 (마이페이지·상점 섹션과 같은 흰 카드 + 명조 제목) */
export function SettingsCard({
  title,
  description,
  action,
  tone = "default",
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** danger: 회원 탈퇴처럼 되돌릴 수 없는 일을 담은 카드(테두리만 옅게 붉힌다) */
  tone?: "default" | "danger";
  className?: string;
  /** 없으면 머리(제목·설명·action)만 있는 카드가 된다(성인작 보기처럼 스위치 하나뿐인 카드) */
  children?: ReactNode;
}) {
  return (
    <section className={cn("rounded-3xl p-5 sm:p-6", SETTINGS_CARD, tone === "danger" && "border-destructive/25", className)}>
      {(title || action) && (
        <div className={cn("flex items-start justify-between gap-3", children != null && "mb-4")}>
          <div className="flex min-w-0 flex-col gap-1">
            {title && (
              <h2 className={cn("font-serif text-base font-bold tracking-tight lg:text-lg", tone === "danger" && "text-destructive")}>{title}</h2>
            )}
            {description && <p className="text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * 카드 안 한 줄: 왼쪽에 이름·설명, 오른쪽에 스위치·버튼. 줄끼리는 가는 선으로 나눈다(첫 줄 위·마지막 줄 아래 여백 없음).
 * control을 넘기면 오른쪽에 둔다. 좁은 화면에서도 설명이 좁은 칸에 갇히지 않게 control은 줄어들지 않는다.
 */
export function SettingsItem({
  label,
  hint,
  control,
  className,
  children,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  control?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-3 border-b border-border/60 py-4 first:pt-0 last:border-b-0 last:pb-0", className)}>
      {(label || hint || control) && (
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            {label}
            {hint && <div className="text-xs leading-relaxed text-muted-foreground">{hint}</div>}
          </div>
          {control && <div className="shrink-0 pt-0.5">{control}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function SettingsSkeleton({ blocks = 2 }: { blocks?: number }) {
  return (
    <div className="flex flex-col gap-5 lg:gap-6">
      {Array.from({ length: blocks }, (_, i) => (
        <Skeleton key={i} className="h-48 w-full rounded-3xl" />
      ))}
    </div>
  );
}
