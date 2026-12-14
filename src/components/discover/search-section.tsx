import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 검색 화면(app/(main)/search/page.tsx) 묶음. 제목은 홈 묶음 제목(home-sections SectionHead)과 같은 고딕으로 세우고,
 * 개수·설명은 제목 옆에 작은 글자로, 오른쪽 끝에는 보조 동작(전체 삭제 등)을 둔다.
 * 최근 검색어(클라이언트)도 같은 모양을 쓰므로 "use client" 없는 파일에 둔다. 태그로 찾기(/tags)의 태그 묶음도 이 모양을 쓴다.
 */
export function SearchSection({
  title,
  count,
  description,
  aside,
  className,
  children,
}: {
  title: string;
  /** 제목 옆 개수 (제작자 1, 캐릭터 60+) */
  count?: string | number;
  /** 제목 옆 작은 설명 (최근 7일) */
  description?: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-3 lg:gap-4", className)}>
      <div className="flex items-end justify-between gap-3">
        <h2 className="flex min-w-0 items-baseline gap-2 text-base font-bold tracking-tight lg:text-xl">
          {title}
          {count !== undefined && <span className="font-sans text-sm font-semibold text-muted-foreground">{count}</span>}
          {description && <span className="font-sans text-xs font-normal text-muted-foreground">{description}</span>}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
