"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 서버에서 결제를 승인한 뒤, 헤더 잔액 등 화면 전체를 한 번 새로 그린다. */
export function RefreshOnMount() {
  const router = useRouter();
  useEffect(() => {
    router.refresh();
  }, [router]);
  return null;
}
