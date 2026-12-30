import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { ProgressLink } from "@/components/layout/intent-link";
import { cn } from "@/lib/utils";

/*
 * 회원·제작자·설정 화면이 함께 쓰는 틀과 머리.
 * 본문 폭은 두 가지다. read(680px)는 읽고 입력하는 화면, list(카탈로그 폭)는 목록·표가 있는 화면이다.
 * 둘 다 왼쪽 줄은 카탈로그 여백(--catalog-gutter)에 맞춰, 화면을 옮겨도 제목 자리가 움직이지 않는다.
 *
 * <PageFrame width="read">
 *   <PageHeader title="세계관 수정" back={{ href: "/my/worlds", label: "내 세계관" }} />
 *   <Suspense>…</Suspense>
 * </PageFrame>
 */

export function PageFrame({ width = "list", className, children }: {
  width?: "list" | "read";
  /** 머리와 본문을 담는 세로 줄(기본 간격 12px) */
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="catalog-width pt-4 pb-16 lg:pt-6">
      <div className={cn("flex min-w-0 flex-col gap-3", width === "read" && "max-w-read", className)}>{children}</div>
    </div>
  );
}

export function PageHeader({ title, back, action, description }: {
  title: ReactNode;
  /** 한 단계 위 화면. label에는 돌아갈 화면의 이름을 적는다 */
  back?: { href: string; label: string };
  /** 제목 오른쪽 단추. 높이 44px(size="lg", "icon-lg")를 쓴다 */
  action?: ReactNode;
  /** 제목만으로 모자랄 때 쓰는 한 문장 */
  description?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-col">
      {back && (
        <ProgressLink href={back.href} className="-mt-2 -ml-1.5 flex min-h-11 w-fit max-w-full items-center gap-0.5 rounded-full pr-3 text-sub font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:-outline-offset-2">
          <ChevronLeft aria-hidden className="size-5 shrink-0" />
          <span className="truncate">{back.label}</span>
        </ProgressLink>
      )}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h1 className="min-w-0 text-page font-bold break-keep">{title}</h1>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {description && <p className="mt-1 max-w-read text-sub break-keep text-muted-foreground">{description}</p>}
    </header>
  );
}
