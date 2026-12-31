"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname } from "next/navigation";

const HIDDEN = [
  /^\/chat\//, /^\/character\/new/, /^\/character\/[^/]+\/edit/,
  /^\/(?:chats|me|notifications|likes|following|settings|badges|my)(?:\/|$)/,
];

/** 화면 높이를 꽉 채우는 대화방·제작 화면과, 내 것만 모은 회원 화면에서는 긴 푸터를 숨긴다. 회원 화면의 약관·공지 링크는 마이에 있다. */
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
