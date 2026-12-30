import type { ReactNode } from "react";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** 설정 항목의 공통 바탕. 경고 영역은 별도 테두리로 구분한다. */
export const SETTINGS_CARD = "border border-border/70 bg-card";

/** 스위치(높이 18px)의 누름 자리를 44px로 넓힌다 */
export const SWITCH_HIT = "after:-inset-y-3.5";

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
    <PageFrame width="read" className="gap-4">
      <PageHeader title={title} back={back} description={description} />
      {children}
    </PageFrame>
  );
}

/** 설정 화면 카드 */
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
    <section className={cn("rounded-card p-4 sm:p-5", SETTINGS_CARD, tone === "danger" && "border-destructive/25", className)}>
      {(title || action) && (
        <div className={cn("flex justify-between gap-3", description ? "items-start" : "items-center", children != null && "mb-4")}>
          <div className="flex min-w-0 flex-col gap-1">
            {title && (
              <h2 className={cn("text-title break-keep", tone === "danger" && "text-destructive")}>{title}</h2>
            )}
            {description && <p className="text-sub break-keep text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * 카드 안 스위치 한 줄. 이름과 설명을 눌러도 바뀌고, 스위치의 누름 자리는 44px이다.
 * 줄끼리는 가는 선으로 나눈다(첫 줄 위·마지막 줄 아래 여백 없음).
 */
export function SettingSwitch({
  id,
  label,
  hint,
  className,
  ...control
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-4 border-b border-border/60 py-3 first:pt-0 last:border-b-0 last:pb-0", className)}>
      <Label htmlFor={id} className={cn("min-h-11 flex-1 flex-col items-start justify-center gap-0.5", !control.disabled && "cursor-pointer")}>
        <span id={`${id}-name`} className="flex items-center gap-1.5 text-body font-semibold">{label}</span>
        {hint && <span id={`${id}-hint`} className="text-sub font-normal break-keep text-muted-foreground">{hint}</span>}
      </Label>
      <Switch id={id} aria-labelledby={`${id}-name`} aria-describedby={hint ? `${id}-hint` : undefined} className={SWITCH_HIT} {...control} />
    </div>
  );
}

export function SettingsSkeleton({ blocks = 2 }: { blocks?: number }) {
  return (
    <div className="flex flex-col gap-4">
      {Array.from({ length: blocks }, (_, i) => (
        <Skeleton key={i} className="h-48 w-full rounded-card" />
      ))}
    </div>
  );
}
