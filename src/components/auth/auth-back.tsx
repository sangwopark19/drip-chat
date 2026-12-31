"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/** 로그인·가입 화면의 뒤로. 외부 브라우저로 바로 열어 돌아갈 기록이 없으면 홈으로 간다. */
export function AuthBack() {
  const router = useRouter();
  return (
    <Button type="button" variant="ghost" size="icon-lg" aria-label="뒤로 가기" className="-ml-3"
      onClick={() => window.history.length > 1 ? router.back() : router.replace("/")}>
      <ChevronLeft />
    </Button>
  );
}
