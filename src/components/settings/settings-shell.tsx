import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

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
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <Link href={back.href} className="flex w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-3.5" /> {back.label}
        </Link>
        <h1 className="text-xl font-bold">{title}</h1>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/** 설정 화면 카드 (마이페이지 Section과 같은 톤) */
export function SettingsCard({
  title,
  description,
  action,
  className,
  children,
}: {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("rounded-2xl border border-border/70 bg-card p-5 sm:p-6", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function SettingsSkeleton({ blocks = 2 }: { blocks?: number }) {
  return (
    <div className="flex flex-col gap-5">
      {Array.from({ length: blocks }, (_, i) => (
        <Skeleton key={i} className="h-48 w-full rounded-2xl" />
      ))}
    </div>
  );
}
