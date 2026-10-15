"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname } from "next/navigation";

const HIDDEN = [/^\/chat\//, /^\/character\/new/, /^\/character\/[^/]+\/edit/];

/** 대화방·제작 화면처럼 화면 높이를 꽉 채우는 페이지에서는 푸터를 숨긴다. */
export function FooterGate({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return HIDDEN.some((re) => re.test(pathname)) ? null : children;
}
