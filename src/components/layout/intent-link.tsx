"use client";

import { useState, type ComponentProps } from "react";
import Link, { useLinkStatus } from "next/link";
import { cn } from "@/lib/utils";

function LinkProgress() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" className="pointer-events-none absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-primary motion-safe:animate-pulse">
      <span className="sr-only">불러오는 중</span>
    </span>
  ) : null;
}

export function ProgressLink({ children, className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props} className={cn("relative", className)}>
      {children}
      <LinkProgress />
    </Link>
  );
}

/**
 * 마우스를 올리거나 손가락을 대거나 키보드로 고른 순간에만 다음 화면을 미리 불러오는 링크.
 * 모든 화면에 함께 나오는 메뉴·탭은 기본 Link로 두면 화면을 한 번 열 때마다 링크 수만큼 요청이 더 나간다.
 * 자동 수집기가 몰리면 그 배수가 그대로 비용이 되므로, 공통 메뉴에는 이 링크를 쓴다.
 */
export function IntentLink({ onPointerEnter, onFocus, ...props }: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [intent, setIntent] = useState(false);
  return (
    <ProgressLink
      {...props}
      prefetch={intent ? null : false}
      onPointerEnter={(event) => {
        setIntent(true);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        setIntent(true);
        onFocus?.(event);
      }}
    />
  );
}
