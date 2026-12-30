"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PageStyle } from "./page-style";

const HIDDEN = [
  /^\/chat\//, /^\/character\/new/, /^\/character\/[^/]+\/edit/,
  /^\/(?:chats|me|notifications|likes|following|settings|badges|my|ai-image)(?:\/|$)/,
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
  // contents: 푸터가 틀(app/(main)/layout.tsx)의 세로 줄에 직접 놓인 것처럼 자리를 잡는다.
  return HIDDEN.some((re) => re.test(pathname)) ? null : <div data-site-footer className="contents">{children}</div>;
}

/**
 * 비회원도 여는 화면(/create)에서 회원에게만 푸터를 숨긴다. 회원인지 확인한 자리에 그린다.
 */
export function HideFooter() {
  return <PageStyle css="[data-site-footer] { display: none; }" />;
}
